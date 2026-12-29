const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const route = '/dashboard/platform/purchasing';
const filters = { q: 'Oat & Co+', supplier: 'north', filter: 'sent', sort: 'eta' };
const view = { ...filters, page: '2' };
const supplier = { id: 'north', name: 'Oat & Co+' };
const rows = ['51', '52'].map(id => ({ id, poNumber: 'PO-' + id, status: 'sent', supplier,
  items: [{ id, productTitle: 'Oats', productSku: 'SKU-' + id, quantity: 1, quantityReceived: 0 }] }));
function result(purchaseOrders, total, page = 1, all = total) {
  return { purchaseOrders, statusCounts: { all, sent: total }, currencyCode: 'USD',
    pagination: { page, pageSize: 50, collections: { purchaseOrders: { total, totalPages: Math.max(1, Math.ceil(total / 50)) } } } };
}

// Actual gated route and list. No operation or form implementations loaded.
async function screen(params, response, options = true, allowed = true) {
  const calls = [];
  const inert = () => null;
  const modules = {
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, redirect: href => { throw Error(href); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageInventory: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: inert },
    '@/components/ui/empty-state': { EmptyState: p => p.title + ' ' + p.description },
    '@/features/platform/components/TaskButton': { TaskButton: p => p.label },
    '@/features/platform/lib/taskActions': { transitionPurchaseOrderTask: assert.fail },
    '../components/CreatePurchaseOrderForm': { CreatePurchaseOrderForm: inert },
    '../components/ReceivePurchaseOrderForm': { ReceivePurchaseOrderForm: p => 'receive:' + p.order.id },
    '../components/SupplierSettlementPanel': { SupplierSettlementPanel: inert },
    '@/features/platform/lib/platformProjections': { platformProjections: {
      purchasingOptions: async kind => {
        if (!options) throw Error('offline');
        return kind === 'supplier' ? [supplier] : [{ id: 'oats', title: 'Oats' }];
      },
      purchasing: async (...args) => {
        calls.push(args);
        if (response instanceof Error) throw response;
        return response;
      },
    } },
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
  const page = await load('@/app/dashboard/(admin)/platform/purchasing/page').default({ searchParams: Promise.resolve(params) });
  const tree = await page.type(page.props);
  assert.deepEqual(calls, [[Number(params.page || 1), 50, params.q || '', '', params.filter || 'open', params.sort || 'newest', params.supplier || '']]);
  return tree;
}
async function render(...args) {
  const html = renderToStaticMarkup(await screen(...args));
  return { html, link(label) {
    const a = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '').startsWith(label));
    assert.ok(a, `missing ${label}`);
    const url = new URL(a[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
    assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
    return Object.fromEntries(url.searchParams);
  } };
}

test('failed read retries the same supplier, search, status, sort and page', async () => {
  for (const failed of [Error('offline'), null, Error('')]) {
    const page = await render(view, failed);
    assert.match(page.html, /role="alert"/);
    assert.doesNotMatch(page.html, /No matching purchase orders|Create the first/);
    assert.deepEqual(page.link('Retry'), view);
  }
});

test('missing rows or an inconsistent empty page do not establish an empty list', async () => {
  for (const failed of [result(null, 0), result([], 1), result([], -1), result([], 0, 2),
    { ...result([], 0), pagination: { ...result([], 0).pagination, pageSize: 5 } },
    { ...result([], 0), pagination: { ...result([], 0).pagination, collections: { purchaseOrders: { total: 0, totalPages: 2 } } } }]) {
    const page = await render(filters, failed);
    assert.match(page.html, /role="alert"/);
    assert.doesNotMatch(page.html, /No matching purchase orders/);
    assert.doesNotMatch((await render(filters, failed, false)).html, /list is still available/);
  }
});

test('a stale page offers the last valid page in the same view', async () => {
  const page = await render({ ...view, page: '7' }, result([], 52, 7));
  assert.doesNotMatch(page.html, /Page 7 of 2|No matching purchase orders/);
  assert.deepEqual(page.link('Go to page 2'), view);
  assert.deepEqual((await render(view, result([], 0, 2))).link('Go to page 1'), { ...filters, page: '1' });
});

test('count drift never replaces a returned keyed PO with stale-page recovery', async () => {
  const split = result([rows[0]], 50, 2, 51);
  split.statusCounts.sent = 51;
  const inconsistent = result([rows[0]], 51, 2);
  inconsistent.pagination.collections.purchaseOrders.totalPages = 1;
  const missing = result([rows[0]], 51, 2);
  delete missing.pagination;
  const changedPage = result([rows[0]], 51, 1);
  for (const reply of [split, result([rows[0]], 0, 2), inconsistent, missing, changedPage, result(rows, 51, 2)]) {
    const tree = await screen(view, reply);
    const walk = node => Array.isArray(node) ? node.flatMap(walk) : node?.props ? [node, ...walk(node.props.children)] : [];
    assert.deepEqual(walk(tree).filter(node => node.props.summary).map(node => node.key), reply.purchaseOrders.map(row => row.id));
    const html = renderToStaticMarkup(tree);
    assert.match(html, /PO-51.*SKU-51.*receive:51/s);
    assert.doesNotMatch(html, /Go to page|No matching purchase orders|role="alert"|Record pages|<output/);
  }
});

test('zero matches for search or supplier do not mean the store needs its first PO', async () => {
  for (const params of [{ q: filters.q }, { supplier: 'north' }, { filter: 'sent' }]) {
    const { html } = await render(params, result([], 0));
    assert.match(html, /No matching purchase orders/);
    assert.doesNotMatch(html, /Create the first|role="alert"/);
  }
  assert.match((await render({}, result([], 0))).html, /No purchase orders yet/);
  assert.match((await render({}, result([], 0, 1, 2))).html, /No matching purchase orders/);
});

test('option failure leaves both same-supplier POs and navigation intact', async () => {
  const page = await render(view, result(rows, 52, 2), false);
  assert.match(page.html, /Can’t create drafts.*list is still available/s);
  assert.match(page.html, /PO-51.*SKU-51.*receive:51.*PO-52.*SKU-52.*receive:52/s);
  assert.deepEqual(page.link('Previous'), { ...filters, page: '1' });
  assert.deepEqual(page.link('Receiving'), { ...filters, filter: 'confirmed' });
  assert.deepEqual(page.link('Show all suppliers'), { q: filters.q, filter: 'sent', sort: 'eta' });
  await assert.rejects(render(view, null, false, false), /404/);
});
