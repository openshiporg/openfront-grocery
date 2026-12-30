const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const view = { page: '2', q: 'Milk', filter: 'expired', sort: 'product' };
const lots = ['A', 'B'].map(id => ({ id, lotNumber: 'LOT-' + id, quantity: 10, quantityRemaining: 4,
  expirationDate: '2020-01-01', isExpired: true, product: { id: 'product-' + id, title: 'Milk' } }));
function result(page, total, rows = [], count = total) {
  return { inventoryLots: rows, products: [], lotViewCounts: { all: count, expired: count, attention: count, empty: 0, expiring: 0 },
    pagination: { page, pageSize: 50, collections: { inventoryLots: { total, totalPages: Math.max(1, Math.ceil(total / 50)) }, products: { total: 0, totalPages: 1 } } } };
}

// Real route and gate; no commands or live reads.
function fixture() {
  let allowed, response, calls;
  const inert = () => null;
  const modules = {
    'next/link': { default: ({ href, children, 'aria-current': current }) => require('react').createElement('a', { href, 'aria-current': current }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, redirect: href => { throw Error(href); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageInventory: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: inert },
    '@/components/ui/empty-state': { EmptyState: p => p.title + ' ' + p.description },
    '@/features/platform/lib/taskActions': { adjustInventoryFormTask: assert.fail },
    '../components/InventorySafetyPanel': { InventorySafetyPanel: inert },
    '../components/CaseConversionPanel': { CaseConversionPanel: inert },
    '../components/InventoryAdjustmentForm': { InventoryAdjustmentForm: p => 'count:' + p.lotId },
    '@/features/platform/lib/platformProjections': { platformProjections: {
      inventory: async (...args) => {
        calls.push(args);
        if (response instanceof Error) throw response;
        return response;
      },
    } },
  };
  function load(key) {
    if (key in modules) return modules[key];
    if (key.startsWith('../')) key = '@/features/platform/inventory/' + key.slice(3);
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
    const page = await load('@/app/dashboard/(admin)/platform/inventory/page').default({ searchParams: Promise.resolve(params) });
    const tree = await page.type(page.props);
    assert.deepEqual(calls, [[Number(params.page || 1), 50, params.q || '', '', params.filter || 'attention', params.sort || 'expiry']]);
    return tree;
  };
}

const screen = fixture();
async function check(params, rows, total, tab = total) {
  const data = result(Number(params.page || 1), total, rows, tab);
  data.pagination.collections.products = { total: 128, totalPages: 3 };
  const html = renderToStaticMarkup(await screen(params, data));
  const outputs = [...html.matchAll(/<output\b[^>]*>(.*?)<\/output>/gs)];
  assert.deepEqual(outputs.map(m => m[1]), [rows.length + ' shown']);
  assert.equal((html.match(/count:/g) || []).length, rows.length);
  const active = html.match(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/s);
  assert.ok(active);
  assert.ok(active[1].includes('>' + tab + '</span>'));
  assert.ok(html.includes('128 products') && html.includes(total + ' inventory lots'));
}

test('The second page of 51 matches shows one lot, not the total', async () => {
  await check(view, lots.slice(0, 1), 51);
  await check({ page: '2' }, lots.slice(0, 1), 51);
});

test('Shown tracks returned lots when the independently read totals drift', async () => {
  for (const total of [52, 51, 50, 0]) await check(view, lots, total, 53);
  await check({ ...view, filter: 'all' }, lots.slice(0, 1), 0, 0);
});

test('Zero rows shown on a stale page and on a genuine zero', async () => {
  await check(view, [], 50);
  await check({}, [], 0);
});

test('A full first page reports the visible rows and retains the total', async () => {
  const full = Array.from({ length: 50 }, (_, i) => ({ ...lots[0], id: String(i), lotNumber: 'LOT-' + i }));
  await check({ q: 'Milk' }, full, 51);
  await check({}, lots, 2);
});

test('No shown count on failed or denied reads', async () => {
  const html = renderToStaticMarkup(await screen(view, Error('Unavailable')));
  assert.doesNotMatch(html, /<output/);
  assert.match(html, /Retry/);
  await assert.rejects(screen(view, null, false), /404/);
});
