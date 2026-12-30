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

test('Shared page two can have waiting results only on page one', async () => {
  const data = result(1, 26);
  data.subscriptions = [{ ...basket, status: 'active' }];
  const html = await render({ page: '2' }, data);
  assert.match(html, /No results shown on this page/);
  assert.doesNotMatch(html, /Nothing is waiting|Every due basket|No baskets shown/);
  assert.match(html, /Milk basket/);
});

test('One schedule on another page is not an empty schedule list', async () => {
  const data = result(26, 1);
  data.runs = [{ ...run, status: 'blocked_stock', order: null }];
  const html = await render({ page: '2' }, data);
  assert.match(html, /No baskets shown on this page/);
  assert.doesNotMatch(html, /No matching baskets|No results shown|Change the status tab/);
  assert.match(html, /Milk run/);
});

test('Filtered stale pages and conflicting independent counts do not claim a global zero', async () => {
  for (const [total, count] of [[25, 25], [0, 1], [1, 0]]) {
    const data = { ...result(total, total), outcome: 'ordered', schedule: 'paused',
      runCounts: { all: count, ordered: count }, scheduleCounts: { all: count, paused: count } };
    const html = await render(view, data);
    assert.match(html, /No results shown on this page/);
    assert.match(html, /No baskets shown on this page/);
    assert.doesNotMatch(html, /No matching|clear the search/);
  }
});

test('Each list uses its own selected count rather than all or the neighbouring list', async () => {
  for (const [r, s] of [[0, 4], [4, 0]]) {
    const data = { ...result(r, s), outcome: 'ordered', schedule: 'paused',
      runCounts: { all: 40, ordered: r }, scheduleCounts: { all: 40, paused: s } };
    const html = await render(view, data);
    assert.match(html, r ? /No results shown on this page/ : /No matching results/);
    assert.match(html, s ? /No baskets shown on this page/ : /No matching baskets/);
    assert.match(html, /Show all results/);
  }
});

test('First use, selected zero and search zero remain distinct', async () => {
  const data = result(0, 0, 1);
  assert.match(await render({}, data), /No results yet.*No recurring baskets yet/s);
  data.runCounts.all = 2;
  data.scheduleCounts.all = 3;
  assert.match(await render({}, data), /Nothing is waiting or blocked.*No matching baskets/s);
  assert.match(await render({ q: 'Tea' }, data), /No matching results.*No matching baskets/s);
});

test('Returned rows survive zero counts; failed reads and denied access do not show empty lists', async () => {
  const html = await render(view, { ...result(0, 0), runs: [run], subscriptions: [basket] });
  assert.match(html, /Milk run.*Order #81.*Milk basket/s);
  assert.doesNotMatch(html, /No results|No baskets|No matching/);
  const failed = await render(view, Error('Read failed'));
  assert.match(failed, /Read failed.*Retry/s);
  assert.doesNotMatch(failed, /No results|No baskets|No matching/);
  await assert.rejects(screen(view, null, false), /404/);
});
