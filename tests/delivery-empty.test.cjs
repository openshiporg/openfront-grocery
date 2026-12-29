const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fs = require('node:fs');
const path = require('node:path');
const route = '/dashboard/platform/delivery';
const view = { q: '12', routes: 'in_progress', slots: 'open', slotSort: 'capacity', readyPage: '2', routePage: '3', slotPage: '4' };
const lanes = [
  ['readyPage', 'readyOrders', 'readyPagination', 'Build a route', '#121'],
  ['routePage', 'deliveryRoutes', 'pagination', 'Routes', '#123'],
  ['slotPage', 'deliverySlots', 'slotPagination', 'Delivery capacity', '12:00'],
];
const order = n => ({ id: 'row-' + n, displayId: n, email: '12@example.invalid', status: 'packed' });
function data(params = view) {
  const result = { readyOrders: [order(121), order(122)], drivers: [], timezone: 'UTC',
    routeView: params.routes || 'open', routeViewCounts: { all: 250, open: 250, in_progress: 250 },
    deliveryRoutes: [123, 124].map(n => ({ id: 'route-' + n, driver: { name: 'Driver 12' }, status: 'in_progress',
      orders: [order(n)], stops: [{ orderId: order(n).id, displayId: n, status: 'in_progress' }] })),
    slotView: params.slots || 'all', slotSort: params.slotSort || 'date',
    deliverySlots: [{ id: 'slot', date: '2030-12-10', startTime: '12:00', endTime: '13:00', capacity: 10, currentBookings: 2, isActive: true }] };
  for (const [param, key, field] of lanes) {
    result[field] = { page: Number(params[param] || 1), pageSize: 50, collections: { [key]: { total: 250, totalPages: 5 } } };
  }
  return result;
}
// Real route, gate, screen, queue and links. All reads are inert. Commands must never run.
function fixture(push = assert.fail) {
  let response, allowed, calls;
  const modules = {
    'next/link': { default: ({ href, children, scroll, ...rest }) => React.createElement('a', { href, ...rest }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, useRouter: () => ({ push, refresh: assert.fail }) },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageDelivery: allowed, canFulfillOrders: false } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => p.children },
    '@/features/platform/components/PlatformWorkflowNav': { PlatformWorkflowNav: () => null },
    '@/features/platform/components/PlatformTime': { PlatformTime: () => null },
    '@/features/platform/delivery/actions': { createDeliveryRouteFromReadyOrders: assert.fail, updateDeliveryRouteStatus: assert.fail, updateDeliverySlotState: assert.fail },
    '../actions': { recordDeliveryStopOutcome: assert.fail },
    './ReturnedDeliveryRescheduleForm': { ReturnedDeliveryRescheduleForm: assert.fail },
    '@/features/platform/lib/platformProjections': { platformProjections: { delivery: async args => {
      calls.push(args);
      if (response instanceof Error) throw response;
      return response;
    } } },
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
    const page = await load('@/app/dashboard/(admin)/platform/delivery/page').default({ searchParams: Promise.resolve(params) });
    const tree = await page.type(page.props);
    assert.deepEqual(calls, [{ search: params.q || '', routeView: params.routes || '', routePage: Number(params.routePage || 1),
      readyPage: Number(params.readyPage || 1), slotPage: Number(params.slotPage || 1), slotView: params.slots || '', slotSort: params.slotSort || '' }]);
    return tree;
  };
}
const render = async (...args) => renderToStaticMarkup(await fixture()(...args));

function empty(params, lane, total, all = 40) {
  const [, key, field] = lane;
  const reply = data(params);
  reply[key] = [];
  reply[field].collections[key] = { total, totalPages: Math.max(1, Math.ceil(total / 50)) };
  if (key === 'deliveryRoutes') reply.routeViewCounts = { all, [reply.routeView]: total };
  return reply;
}
const area = (html, title) => html.split('<section').find(part => part.includes(title));
const zero = ['No orders ready to route', 'No routes in this state', 'No slots match'];
const local = ['Orders not shown on this page', 'Routes not shown on this page', 'Slots not shown on this page'];
for (const [i, lane] of lanes.entries()) {
  const [param, key, field, title, identity] = lane;
  test(title + ': counted matches never mean a zero queue, even on page one', async () => {
    const screen = fixture();
    for (const q of ['', '12']) for (const [page, total] of [[1, 1], [2, 1], [2, 151]]) {
      const p = { ...view, q, [param]: String(page) };
      const reply = empty(p, lane, total, 0);
      const html = area(renderToStaticMarkup(await screen(p, reply)), title);
      assert.ok(html.includes(local[i]));
      assert.match(html, /Other pages may have/);
      assert.doesNotMatch(html, /Nothing to route|No .*match the search|No routes yet|Every route is completed|No slots match|Change the slot filter|No routes match/);
    }
  });
  test(title + ': genuine zero, unknown and returned records with count drift', async () => {
    const screen = fixture();
    const p = { ...view, q: '', [param]: '1' };
    const none = area(renderToStaticMarkup(await screen(p, empty(p, lane, 0))), title);
    assert.ok(none.includes(zero[i]));
    assert.doesNotMatch(none, /Other pages may have/);
    for (const total of [-1, 0.5]) {
      const html = area(renderToStaticMarkup(await screen(p, empty(p, lane, total))), title);
      assert.ok(html.includes(local[i]));
      assert.match(html, /Other pages may have/);
      assert.doesNotMatch(html, /were counted|No routes yet|Nothing to route|No slots match/);
    }
    // Unknown at the client boundary, before any assumption about the total.
    const tree = await screen(p, empty(p, lane, 1));
    const walk = n => Array.isArray(n) ? n.flatMap(walk) : n?.props ? [n, ...walk(n.props.children)] : [];
    const client = walk(tree).find(n => n.props.routeViewCounts);
    const unknown = [{ readyTotal: undefined }, { routeViewCounts: { all: 0 } }, { slotTotal: undefined }][i];
    assert.ok(area(renderToStaticMarkup(React.cloneElement(client, unknown)), title).includes(local[i]));
    const drift = empty(view, lane, 0);
    drift[key] = data()[key];
    const html = area(renderToStaticMarkup(await screen(view, drift)), title);
    assert.ok(html.includes(identity));
    assert.ok(!html.includes(local[i]));
  });
}

test('zero under a search is not a claim about every route or ready order', async () => {
  const screen = fixture();
  for (const routes of ['open', 'planning', 'in_progress', 'completed', 'all']) {
    const p = { ...view, routes };
    const html = area(renderToStaticMarkup(await screen(p, empty(p, lanes[1], 0, 0))), 'Routes');
    assert.match(html, /No routes match/);
    const counted = area(await render(p, empty(p, lanes[1], 3, 0)), 'Routes');
    assert.match(counted, /Routes not shown on this page/);
    assert.doesNotMatch(counted, /Create a route from packed orders|No delivery routes match/);
    assert.doesNotMatch(html, /No routes yet|Create a route from packed orders|Every route is completed/);
  }
  assert.match(area(await render(view, empty(view, lanes[0], 0)), 'Build a route'), /No matching ready orders/);
  const all = { routes: 'all' };
  assert.match(area(await render(all, empty(all, lanes[1], 0)), 'Routes'), /No routes yet/);
  assert.match(area(await render({}, empty({}, lanes[1], 0, 5)), 'Routes'), /No open routes/);
  const unknown = empty(view, lanes[1], undefined, 0);
  assert.match(area(await render(view, unknown), 'Routes'), /Routes not shown on this page/);
});
