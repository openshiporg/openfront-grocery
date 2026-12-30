const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const view = { page: '2', q: 'Milk', outcome: 'ordered', schedule: 'paused' };
const run = { id: 'r', productTitle: 'Milk run', quantity: 2, dueAt: '2026-12-01', status: 'ordered', order: { id: 'o', displayId: 81 } };
const basket = { id: 's', product: 'Milk basket', quantity: 2, frequency: 'weekly', nextDeliveryDate: '2026-12-01', status: 'paused' };
// Real route and gate; no commands or live reads.
function fixture() {
  let allowed, response, calls;
  const inert = () => null;
  const modules = {
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, redirect: href => { throw Error(href); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageOrders: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: inert },
    '@/components/ui/empty-state': { EmptyState: p => p.title + ' ' + p.description },
    '../components/RunDueSubscriptionsButton': { RunDueSubscriptionsButton: inert },
    '../components/LoyaltyRulesForm': { LoyaltyRulesForm: inert },
    '@/features/platform/lib/platformClient': { keystoneClient: async (query, args, options) => {
      assert.equal(options.cache, 'no-store');
      if (query.includes('authenticatedItem')) return { success: true, data: { authenticatedItem: { role: { canManageOrders: allowed } } } };
      assert.match(query, /groceryRecurringOverview.*customerOnly:false/);
      calls.push(args);
      return response instanceof Error ? { success: false, error: response.message } : { success: true, data: { groceryRecurringOverview: response } };
    } },
  };
  function load(key) {
    if (key in modules) return modules[key];
    if (key.startsWith('../')) key = '@/features/platform/subscriptions/' + key.slice(3);
    if (!key.startsWith('@/') && !key.startsWith('./')) return require(key);
    const root = key.replace(/^@\//, '').replace(/^\.\//, 'features/platform/components/');
    const fileName = root + (require('node:fs').existsSync(root + '.tsx') ? '.tsx' : '.ts');
    const { outputText } = ts.transpileModule(read(fileName, 'utf8'), { fileName,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const out = {};
    Function('exports', 'require', outputText)(out, load);
    return modules[key] = out;
  }
  return async (params, reply, access = true) => {
    allowed = access;
    response = reply;
    calls = [];
    const page = await load('@/app/dashboard/(admin)/platform/subscriptions/page').default({ searchParams: Promise.resolve(params) });
    const tree = await page.type(page.props);
    assert.equal(calls.length, 1);
    return tree;
  };
}

const screen = fixture();
const render = async (...args) => renderToStaticMarkup(await screen(...args));

const path = '/dashboard/platform/subscriptions';
async function retry(params) {
  const html = await render(params, Error('Read failed'));
  assert.match(html, /role="alert"/);
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)];
  assert.equal(links.length, 1);
  assert.match(links[0][2], /Retry/);
  const url = new URL(links[0][1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + path);
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  return Object.fromEntries(url.searchParams);
}

test('Retry restores both recurring lists and does not send the search to orders', async () => {
  const next = await retry(view);
  assert.deepEqual(next, view);
  assert.deepEqual(await retry(next), view);
  const html = await render(next, { runs: [run], subscriptions: [basket], outcome: 'ordered', schedule: 'paused' });
  assert.match(html, /Milk run.*Order #81.*Milk basket/s);
  assert.match(html, /href="\/dashboard\/platform\/orders\?order=o&amp;filter=all"/);
  assert.doesNotMatch(html, /Retry/);
  await assert.rejects(screen(view, null, false), /404/);
});

test('First values only for supported filters and literal all', async () => {
  for (const outcome of ['waiting', 'ordered', 'closed', 'all']) {
    for (const schedule of ['active', 'paused', 'cancelled', 'all']) {
      const q = outcome === 'all' ? 'all' : 'Tea +% & 茶?#';
      const args = { q: [' ' + q + ' ', 'other'], outcome: [outcome, 'private'], schedule: [schedule, 'private'],
        page: ['002', '4'], pageSize: '60', order: 'o', note: 'private', filter: 'other', returnTo: '//outside.invalid' };
      assert.deepEqual(await retry(args), { q, outcome, schedule, page: '2' });
    }
  }
});

test('Omit inactive raw values rather than converting invalid views to all', async () => {
  for (const bad of ['', ' unknown ', ' ALL ', 'ordered ', ' paused', '%61ll', 'private@example.invalid']) {
    assert.deepEqual(await retry({ outcome: [bad, 'ordered'], schedule: [bad, 'paused'], q: [' ', 'private'] }), {});
  }
  assert.deepEqual(await retry({ outcome: 'paused', schedule: 'closed' }), {});
  assert.deepEqual(await retry({}), {});
});

test('Canonical valid supplied pages only', async () => {
  for (const [raw, page] of [[' 000001 ', '1'], [' 002 ', '2'], ['100000', '100000'], ['100001'], ['0000001'], ['-1'], ['+1'], ['1e2'], ['%32'], ['2.0'], ['0']]) {
    assert.deepEqual(await retry({ page: [raw, '3'] }), page ? { page } : {});
  }
});

test('Only the active representable search prefix travels', async () => {
  for (const q of ['x'.repeat(100), 'x'.repeat(98) + '𠀀', 'x'.repeat(99) + '�', 'x'.repeat(98) + ' z']) {
    assert.deepEqual(await retry({ q: '  ' + q + 'inactive' }), { q });
  }
});

test('Explicitly unavailable instead of a substituted read', async () => {
  const searches = [' ', '\t', '\u3000', '𠀀', '𝄞'].map(tail => ({ q: 'x'.repeat(99) + tail + 'inactive' }));
  for (const input of [...searches, { outcome: 'constructor' }, { schedule: 'toString' }]) {
    const html = await render({ ...view, ...input }, Error('Read failed'));
    assert.match(html, /role="alert"/);
    assert.match(html, /can’t be retried exactly/);
    assert.doesNotMatch(html, /Retry|inactive|href=/);
  }
});
