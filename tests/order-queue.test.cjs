const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const route = '/dashboard/platform/orders';
const filters = { q: 'tea & 2+', filter: 'picking', sort: 'oldest' };
const id = 'one+two';
const row = { id, displayId: 17, status: 'picking', payments: [], lineItems: [], totalCents: 100, currencyCode: 'USD' };
const list = { ...filters, page: '3' };
const detail = { ...filters, order: id, returnPage: '3' };

// Render the gated route, real queue, tabs, toolbar, rows and pager. No commands or network.
async function render(params, response, allowed = true) {
  const calls = [];
  const inert = () => null;
  const modules = {
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, redirect: href => { throw Error(href); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageOrders: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: inert },
    '@/components/ui/empty-state': { EmptyState: p => p.title },
    '@/features/platform/components/TaskButton': { TaskButton: inert },
    '@/features/platform/components/PlatformWorkflowNav': { PlatformWorkflowNav: inert },
    '@/features/platform/orders/components/OrderAfterSalesActions': { OrderAfterSalesActions: inert },
    '@/features/platform/lib/taskActions': { advanceOrderTask: assert.fail, reconcileCheckoutTask: assert.fail },
    '@/features/platform/lib/platformProjections': { platformProjections: { orders: async (...args) => {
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
  const page = await load('@/app/dashboard/(admin)/platform/orders/page').default({ searchParams: Promise.resolve(params) });
  const html = renderToStaticMarkup(await page.type(page.props));
  assert.deepEqual(calls, [[Number(params.page || 1), 50, { search: params.q || '', view: params.filter || 'all', sort: params.sort || 'newest', orderId: params.order || '' }]]);
  return { html, link(label) {
    const a = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '').startsWith(label));
    assert.ok(a, `missing ${label}`);
    const url = new URL(a[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
    assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
    return Object.fromEntries(url.searchParams);
  } };
}
const one = { orders: [row], totalOrders: 1, totalPages: 1, page: 1 };
const empty = { ...one, orders: [], totalOrders: 0 };

test('picking queue → exact order → same search, status, sort and page', async () => {
  const queue = await render(list, { ...one, totalOrders: 151, page: 3, totalPages: 4 });
  assert.deepEqual(queue.link('Next'), { ...list, page: '4' });
  assert.match(queue.html, /name="filter" value="picking"/);
  const target = queue.link('View order #17');
  assert.deepEqual(target, detail);
  const record = await render(target, one);
  assert.match(record.html, /<details open=""/);
  assert.deepEqual(record.link('Back to orders'), list);
});

test('status tabs and metrics exit exact-order mode and restart paging', async () => {
  const record = await render(detail, one);
  assert.deepEqual(record.link('Pending'), { ...filters, filter: 'pending' });
  assert.deepEqual(record.link('Active orders'), { ...filters, filter: 'active' });
});

for (const params of [list, detail]) test(`retry retains ${params.order ? 'order and return page' : 'queue'} after failed read`, async () => {
  for (const failed of [new Error('offline'), null, { ...empty, orders: null }, { orders: [] }, { ...empty, totalPages: 0 }]) {
    const page = await render(params, failed);
    assert.match(page.html, /role="alert"/);
    assert.doesNotMatch(page.html, /No matching orders|No orders yet|Order not found/);
    assert.deepEqual(page.link('Retry'), params);
    if (params.order) assert.deepEqual(page.link('Back to orders'), list);
  }
});

test('customer deep link exits to the selected queue, not the same order', async () => {
  const page = await render({ order: id, filter: 'all' }, one);
  assert.deepEqual(page.link('Picking'), { filter: 'picking', sort: 'newest' });
  assert.doesNotMatch(page.html, /aria-current="page"/);
  assert.deepEqual(page.link('Back to orders'), { filter: 'all', sort: 'newest', page: '1' });
});

test('inconsistent count is not an empty queue', async () => {
  const page = await render(filters, { ...one, orders: [] });
  assert.match(page.html, /role="alert"/);
  assert.doesNotMatch(page.html, /No matching orders/);
});

test('stale exact page redirects to that order, not an unrelated list', async () => {
  await assert.rejects(render({ ...detail, page: '8' }, { ...one, orders: [], page: 8 }), error => {
    const url = new URL(error.message, 'https://fixture.invalid');
    assert.equal(url.pathname, route);
    assert.deepEqual(Object.fromEntries(url.searchParams), detail);
    return true;
  });
});

test('stale queue still redirects to last page with filters', async () => {
  await assert.rejects(render(list, { ...empty, totalOrders: 71, totalPages: 2, page: 3 }), error => {
    const url = new URL(error.message, 'https://fixture.invalid');
    assert.equal(url.pathname, route);
    assert.deepEqual(Object.fromEntries(url.searchParams), { ...list, page: '2' });
    return true;
  });
});

test('missing linked order differs from no matches and first use', async () => {
  const missing = await render(detail, empty);
  assert.match(missing.html, /Order not found/);
  assert.deepEqual(missing.link('Back to orders'), list);
  assert.match((await render(filters, empty)).html, /No matching orders/);
  assert.match((await render({ filter: 'all' }, empty)).html, /No orders yet/);
  await assert.rejects(render(list, one, false), /404/);
});
