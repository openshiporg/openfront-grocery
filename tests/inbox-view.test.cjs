const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fs = require('node:fs');
const path = require('node:path');
const route = '/dashboard/platform/messages';
const filters = ['open', 'new', 'in_progress', 'replied', 'closed', 'all'];
const failed = { success: false, error: 'Unavailable' };
function rows(status = 'new') {
  return ['A', 'B'].map((ref, i) => ({ id: 'id-' + ref, reference: 'REF-' + ref, name: 'Sam Lee',
    subject: 'Delivery & timing', email: ref + '@example.invalid', phone: '+1202555010' + i,
    orderNumber: String(121 + i), message: 'Question ' + ref, status, staffNotes: 'Note ' + ref,
    createdAt: '2026-01-01T00:00:00Z' }));
}
const success = (contactMessages, contactMessagesCount) => ({ success: true, data: { contactMessages, contactMessagesCount, newCount: 41, progressCount: 30 } });
function fixture(push = assert.fail) {
  let response, allowed, calls;
  const modules = {
    'next/link': { default: ({ href, children, scroll, ...rest }) => React.createElement('a', { href, ...rest }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, useRouter: () => ({ push, refresh: assert.fail }) },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageOrders: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/platform/components/PlatformWorkflowNav': { PlatformWorkflowNav: () => null },
    '@/features/platform/components/PlatformTime': { PlatformTime: () => null },
    './actions': { updateContactMessage: assert.fail },
    '@/features/platform/lib/platformClient': { keystoneClient: async (query, args, options) => {
      assert.match(query, /contactMessages\(where: \$where, take: 25, skip: \$skip/);
      assert.equal(options.cache, 'no-store');
      calls.push(args);
      return response;
    } },
  };
  function load(key, parent = '.') {
    if (key in modules) return modules[key];
    if (!key.startsWith('@/') && !key.startsWith('.')) return require(key);
    const file = key.startsWith('@/') ? key.slice(2) : path.join(parent, key);
    if (modules[file]) return modules[file];
    const fileName = file + (fs.existsSync(file + '.tsx') ? '.tsx' : '.ts');
    const { outputText } = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), { fileName,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const out = {};
    Function('exports', 'require', outputText)(out, id => load(id, path.dirname(fileName)));
    return modules[file] = out;
  }
  return async (params, reply, access = true) => {
    response = reply; allowed = access; calls = [];
    const page = await load('@/app/dashboard/(admin)/platform/messages/page').default({ searchParams: Promise.resolve(params) });
    const tree = await page.type(page.props);
    const filter = filters.includes(params.filter) ? params.filter : 'open';
    const where = filter === 'all' ? {} : filter === 'open' ? { status: { in: ['new', 'in_progress'] } } : { status: { equals: filter } };
    assert.deepEqual(calls, [{ where, skip: (Number(params.page || 1) - 1) * 25 }]);
    return tree;
  };
}
const render = async (...args) => renderToStaticMarkup(await fixture()(...args));
function retry(html) {
  assert.match(html, /role="alert"/);
  const href = html.match(/<a [^>]*href="([^"]+)"[^>]*>[^]*?Retry<\/a>/)?.[1];
  assert.ok(href);
  return href.replaceAll('&amp;', '&');
}

test('failed inbox read preserves only the selected queue and page through repeated Retry', async () => {
  const screen = fixture();
  for (const filter of filters) {
    const p = { filter, page: '3' };
    for (const result of [failed, { success: true, data: null }]) {
      const html = renderToStaticMarkup(await screen({ ...p, phone: 'private', email: 'secret', returnTo: 'outside' }, result));
      const href = retry(html);
      assert.equal(href, route + '?filter=' + filter + '&page=3');
      const again = Object.fromEntries(new URL(href, 'https://fixture.invalid').searchParams);
      assert.equal(retry(renderToStaticMarkup(await screen(again, failed))), href);
    }
  }
  await assert.rejects(screen({}, failed, false), /404/);
});

test('Retry uses normalized defaults and never carries arbitrary values', async () => {
  assert.equal(retry(await render({ filter: 'invalid&email=secret', page: '0002' }, failed)), route + '?filter=open&page=2');
  assert.equal(retry(await render({}, failed)), route + '?filter=open&page=1');
});

test('positive filtered total with no rows is not an empty inbox', async () => {
  const screen = fixture();
  for (const [page, count] of [['1', 1], ['2', 1], ['2', 55]]) {
    const html = renderToStaticMarkup(await screen({ filter: 'closed', page }, success([], count)));
    assert.match(html, /No messages shown on this page/);
    assert.match(html, /Other pages may have matching messages/);
    assert.doesNotMatch(html, /No messages here|Messages from the storefront Help page appear here/);
  }
  assert.match(renderToStaticMarkup(await screen({ filter: 'closed' }, success([], 0))), /No messages here/);
});

test('same-name messages keep distinct existing references, contacts and notes despite count drift', async () => {
  const html = await render({ filter: 'new', page: '2' }, success(rows(), 0));
  const articles = html.split('<article').slice(1);
  assert.equal(articles.length, 2);
  rows().forEach((row, i) => {
    for (const value of [row.name, row.reference, row.staffNotes, row.message, 'mailto:' + row.email, 'tel:' + row.phone, 'orders?q=' + row.orderNumber]) assert.ok(articles[i].includes(value));
  });
  assert.doesNotMatch(html, /No messages shown|No messages here/);
});
