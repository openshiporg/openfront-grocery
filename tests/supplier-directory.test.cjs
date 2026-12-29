const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const route = '/dashboard/platform/suppliers';
const filters = { q: 'Tea & Co+', filter: 'open_po', sort: 'products' };
const page = { ...filters, page: '2' };
const suppliers = ['north', 'south'].map(id => ({ id, name: filters.q, email: id + '@example.invalid',
  deliveryDays: ['mon'], productCount: 2, purchaseOrderCount: 1, openPurchaseOrderCount: 1, minimumOrderCents: 0 }));
function result(rows, total, current = 1) {
  return { suppliers: rows, currencyCode: 'USD', viewCounts: { all: total, open_po: total },
    pagination: { page: current, pageSize: 50, collections: { suppliers: { total, totalPages: Math.max(1, Math.ceil(total / 50)) } } } };
}

// Real gated route and directory primitives; intercept the read and keep all forms inert.
async function render(params, response, allowed = true) {
  const calls = [];
  const modules = {
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageSuppliers: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/components/ui/empty-state': { EmptyState: p => p.title },
    '../components/SupplierForm': { SupplierForm: p => 'form:' + (p.supplier?.id || 'new') },
    '../components/SupplierCommercialTerms': { SupplierCommercialTerms: p => 'terms:' + p.supplierId },
    '@/features/platform/lib/platformProjections': { platformProjections: { suppliers: async (...args) => {
      calls.push(args);
      if (response instanceof Error) throw response;
      return response;
    } } },
  };
  function load(key) {
    if (key in modules) return modules[key];
    if (!key.startsWith('@/') && !key.startsWith('./')) return require(key);
    const root = key.replace(/^@\//, '').replace(/^\.\//, 'features/platform/components/');
    const fileName = root + (require('node:fs').existsSync(root + '.tsx') ? '.tsx' : '.ts');
    const { outputText } = ts.transpileModule(read(fileName, 'utf8'), { fileName,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const out = {};
    Function('exports', 'require', outputText)(out, load);
    return modules[key] = out;
  }
  const page = await load('@/app/dashboard/(admin)/platform/suppliers/page').default({ searchParams: Promise.resolve(params) });
  const html = renderToStaticMarkup(await page.type(page.props));
  assert.deepEqual(calls, [[Number(params.page || 1), 50, params.q || '', '', params.filter || 'all', params.sort || 'name']]);
  return html;
}

function target(html, label) {
  const link = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '').startsWith(label));
  assert.ok(link, 'missing ' + label);
  const url = new URL(link[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
  return Object.fromEntries(url.searchParams);
}

test('failed read retries the same supplier search, status, sort and page', async () => {
  const html = await render({ ...page, email: 'private', phone: 'private', returnTo: 'outside', pageSize: '90' }, Error('offline'));
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /No matching|No suppliers/);
  const retry = target(html, 'Retry');
  assert.deepEqual(retry, page);
  assert.deepEqual(target(await render(retry, null), 'Retry'), page);
  assert.match(await render(retry, result(suppliers, 52, 2)), /north@example.invalid/);
});

test('missing or inconsistent directory is not a successful empty search', async () => {
  for (const bad of [null, {}, Error(''), result(null, 0), result([], 2), result([], -1), result([], 0.5), result([], '0'), result([], null), result({}, 0),
    result([], 0, 2), { ...result([], 0), pagination: { ...result([], 0).pagination, pageSize: 5 } },
    { ...result([], 0), pagination: { ...result([], 0).pagination, collections: { suppliers: { total: 0, totalPages: 0 } } } }]) {
    const html = await render(filters, bad);
    assert.match(html, /role="alert"/);
    assert.doesNotMatch(html, /No matching|No suppliers/);
    assert.deepEqual(target(html, 'Retry'), { ...filters, page: '1' });
  }
});

test('returned suppliers outrank stale, missing or inconsistent counts', async () => {
  const missing = result(suppliers, 52, 2);
  delete missing.pagination;
  const wrongSize = result(suppliers, 52, 2);
  wrongSize.pagination.pageSize = 1;
  for (const reply of [missing, wrongSize, result(suppliers, 52, 1),
    ...[51, 50, 0, -1, 53.5, '55', null, Number.MAX_SAFE_INTEGER + 1].map(total => result(suppliers, total, 2))]) {
    const html = await render(page, reply);
    assert.doesNotMatch(html, /role="alert"|No matching suppliers|No suppliers yet|Go to page|Record pages/);
    for (const { id } of suppliers) {
      assert.ok(html.includes('form:' + id));
      assert.ok(html.includes('terms:' + id));
      assert.ok(html.includes('/dashboard/platform/purchasing?supplier=' + id + '&amp;filter=all"'));
    }
  }
});

test('a stale page offers the last available page with the same filters', async () => {
  const html = await render({ ...filters, page: '7' }, result([], 52, 7));
  assert.doesNotMatch(html, /No matching suppliers|Page 7 of 2/);
  assert.deepEqual(target(html, 'Go to page 2'), page);
  const gone = await render(page, result([], 0, 2));
  assert.deepEqual(target(gone, 'Go to page 1'), { ...filters, page: '1' });
});

test('real empty store and zero search matches are distinct', async () => {
  assert.match(await render({}, result([], 0)), /No suppliers yet/);
  for (const p of [{ q: 'Tea' }, { filter: 'cod' }]) assert.match(await render(p, result([], 0)), /No matching suppliers/);
  const empty = await render(filters, result([], 0));
  assert.match(empty, /No matching suppliers/);
  assert.doesNotMatch(empty, /role="alert"/);
});

test('same name keeps each contact, purchasing link and inline form on its own ID', async () => {
  const html = await render(page, result(suppliers, 52, 2));
  assert.deepEqual(target(await render(page, result(suppliers, 101, 2)), 'Next'), { ...page, page: '3' });
  assert.deepEqual(target(html, 'Previous'), { ...filters, page: '1' });
  assert.deepEqual(target(html, 'No products'), { ...filters, filter: 'no_products' });
  assert.match(html, /name="filter" value="open_po"/);
  assert.match(html, /name="q"[^>]*value="Tea &amp; Co\+"/);
  const rows = html.split('href="mailto:').slice(1);
  assert.equal(rows.length, 2);
  for (const [i, { id, email }] of suppliers.entries()) {
    assert.ok(rows[i].startsWith(email + '"'));
    assert.ok(rows[i].includes('terms:' + id));
    assert.ok(rows[i].includes('form:' + id));
    assert.ok(rows[i].includes('/dashboard/platform/purchasing?supplier=' + id + '&amp;filter=all"'));
  }
  await assert.rejects(render(page, null, false), /404/);
});
