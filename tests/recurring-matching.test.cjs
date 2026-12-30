const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const view = { page: '2', q: 'Milk', outcome: 'ordered', schedule: 'paused' };
const run = { id: 'r', productTitle: 'Milk run', quantity: 2, dueAt: '2026-12-01', status: 'ordered', order: { id: 'o', displayId: 81 } };
const basket = { id: 's', product: 'Milk basket', quantity: 2, frequency: 'weekly', nextDeliveryDate: '2026-12-01', status: 'paused' };
function result(r, s, page = 2) {
  const collection = total => ({ total, totalPages: Math.max(1, Math.ceil(total / 25)) });
  return { subscriptions: [], runs: [], runCounts: { all: r, waiting: r }, scheduleCounts: { all: s, active: s },
    outcome: 'waiting', schedule: 'active', pagination: { page, pageSize: 25, collections: { runs: collection(r), subscriptions: collection(s) } } };
}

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
    assert.deepEqual(calls, [{ page: Number(params.page || 1), search: params.q || '', outcome: params.outcome || 'waiting', schedule: params.schedule || 'active' }]);
    return tree;
  };
}

const screen = fixture();
const render = async (...args) => renderToStaticMarkup(await screen(...args));

async function check(page, r, s, runTotal, basketTotal, expected, size = 25) {
  const data = result(0, 0, page);
  data.pagination.pageSize = size;
  data.runs = Array.from({ length: r }, (_, i) => ({ ...run, id: 'r' + i, productTitle: 'Milk run ' + i }));
  data.subscriptions = Array.from({ length: s }, (_, i) => ({ ...basket, id: 's' + i, product: 'Milk basket ' + i }));
  for (const [key, total] of [['runs', runTotal], ['subscriptions', basketTotal]]) {
    const collection = data.pagination.collections[key];
    if (total === undefined) delete collection.total;
    else collection.total = total;
    collection.totalPages = Number.isSafeInteger(total) ? Math.max(1, Math.ceil(total / size)) : 1;
  }
  const html = await render({ ...view, page: String(page) }, data);
  const outputs = [...html.matchAll(/<output\b[^>]*>(.*?)<\/output>/gs)].map(m => m[1]);
  assert.deepEqual(outputs, expected === null ? [] : [expected + ' matching']);
  for (const row of data.runs) assert.ok(html.includes(row.productTitle));
  for (const row of data.subscriptions) assert.ok(html.includes(row.product));
}

test('Each list needs enough matches for its own returned rows', async () => {
  await check(1, 2, 2, 1, 2, null);
  await check(1, 2, 2, 2, 1, null);
  await check(1, 2, 2, 0, 0, null);
  await check(1, 2, 2, 1, 40, null);
});

test('Later-page rows also require the skipped matches', async () => {
  await check(2, 2, 2, 26, 27, null);
  await check(2, 2, 2, 27, 26, null);
  await check(3, 1, 1, 50, 51, null);
  await check(3, 1, 1, 51, 51, 102);
  await check(2, 1, 1, 11, 11, 22, 10);
  await check(2, 1, 1, 11, 11, null, 0);
  await check(2, 2, 1, 26, 27, null);
  await check(2, 1, 2, 27, 26, null);
});

test('Valid matching totals include both lists even when one page is empty', async () => {
  await check(1, 0, 0, 0, 0, 0);
  await check(1, 2, 1, 2, 1, 3);
  await check(2, 1, 0, 26, 1, 27);
  await check(2, 0, 1, 1, 26, 27);
  await check(2, 0, 0, 25, 25, 50);
  await check(2, 2, 2, 27, 27, 54);
});

test('Missing totals cannot be replaced with page lengths', async () => {
  await check(2, 2, 2, undefined, 27, null);
  await check(2, 2, 2, 27, undefined, null);
  await check(1, 0, 0, undefined, undefined, null);
});

test('Reject malformed totals and unsafe sums', async () => {
  for (const value of [null, '27', -1, 0.5, Infinity, NaN]) {
    await check(1, 0, 0, value, 2, null);
    await check(1, 0, 0, 2, value, null);
  }
  await check(1, 1, 1, Number.MAX_SAFE_INTEGER, 2, null);
});
