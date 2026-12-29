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
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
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
const render = async (...args) => renderToStaticMarkup(await screen(...args));
for (const params of [{ page: '2' }, view, { ...view, filter: 'all' }]) {
  test('A positive lot total with an empty page does not clear the queue: ' + (params.filter || 'attention'), async () => {
    for (const total of [1, 50, 51]) {
      const html = await render(params, result(2, total));
      assert.match(html, /No lots shown on this page/);
      assert.doesNotMatch(html, /No lots need attention|No lot with stock|No matching lots|receive stock through Purchasing/);
      assert.match(html, /Show all lots/);
    }
  });
}

test('A gap on page one is not a global zero', async () => {
  assert.match(await render({}, result(1, 1)), /No lots shown on this page/);
  for (const params of [{}, { filter: 'expired' }, { filter: 'all' }]) {
    for (const reply of [result(1, 0, [], 1), result(1, 1, [], 0)]) {
      const html = await render(params, reply);
      assert.match(html, /No lots shown on this page/);
      assert.doesNotMatch(html, /No lot with stock|receive stock through Purchasing/);
    }
  }
  const other = result(1, 0);
  other.lotViewCounts.all = 10;
  assert.match(await render({}, other), /No lots need attention/);
});

test('Zero, returned rows, read errors and denial remain distinct', async () => {
  assert.match(await render({}, result(1, 0)), /No lots need attention/);
  assert.match(await render({ q: 'Tea' }, result(1, 0)), /No matching lots/);
  assert.match(await render({ filter: 'expired' }, result(1, 0)), /No matching lots/);
  const html = await render(view, result(2, 0, lots));
  assert.match(html, /LOT-A.*count:A.*LOT-B.*count:B/s);
  assert.doesNotMatch(html, /No lots|No matching lots/);
  const error = await render(view, Error('Read failed'));
  assert.match(error, /Read failed.*Retry/s);
  assert.doesNotMatch(error, /No lots|No matching lots/);
  await assert.rejects(screen(view, null, false), /404/);
});
