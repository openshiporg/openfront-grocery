const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fs = require('node:fs');
const path = require('node:path');
const route = '/dashboard/platform/pickup';
const view = { q: '12', slots: 'open', slotSort: 'capacity', arrivalPage: '2', stagedPage: '3', slotPage: '4' };
const lanes = [
  ['arrivalPage', 'arrivals', 'pagination', 'arrivals', 'Curbside arrivals'],
  ['stagedPage', 'stagedOrders', 'stagedPagination', 'staged', 'Staged for pickup'],
  ['slotPage', 'pickupSlots', 'slotPagination', 'pickupSlots', 'Pickup slots'],
];
const order = n => ({ id: 'row-' + n, displayId: n, email: '12@example.invalid', status: 'packed' });
function data(params = view) {
  const result = { arrivals: [order(121)], stagedOrders: [order(122), order(123)], slotView: params.slots || 'all',
    slotSort: params.slotSort || 'date', parkingSpots: [], occupiedSpotIds: [],
    pickupSlots: [{ id: 'slot', date: '2026-12-10', startTime: '12:00', endTime: '13:00', maxOrders: 10, currentOrders: 2, isActive: true, isAvailable: true }] };
  for (const [param, , field, key] of lanes) {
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
    '@/components/ui/empty-state': { EmptyState: p => p.title + p.description },
    '@/features/storefront/lib/data/store': { getStore: async () => ({}) },
    '@/features/platform/pickup/actions': { completePickupOrderHandoff: assert.fail, updateParkingSpotState: assert.fail, updatePickupSlotState: assert.fail },
    '@/features/platform/lib/platformProjections': { platformProjections: { pickup: async args => {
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
    const page = await load('@/app/dashboard/(admin)/platform/pickup/page').default({ searchParams: Promise.resolve(params) });
    const tree = await page.type(page.props);
    assert.deepEqual(calls, [{ search: params.q || '', arrivalPage: Number(params.arrivalPage || 1),
      stagedPage: Number(params.stagedPage || 1), slotPage: Number(params.slotPage || 1), slotView: params.slots || '', slotSort: params.slotSort || '' }]);
    return tree;
  };
}
const render = async (...args) => renderToStaticMarkup(await fixture()(...args));
function target(html, text) {
  const a = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '') === text);
  assert.ok(a, 'missing ' + text);
  const url = new URL(a[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
  return Object.fromEntries(url.searchParams);
}
const section = (html, title) => html.split('<section').find(part => part.includes(title));

for (const [i, [param, rows, field, key, title]] of lanes.entries()) {
  const empty = ['No one is waiting', 'Nothing staged', 'No slots match'][i];
  const identity = ['#121', '#122', '12:00'][i];
  const make = (params, total, returned = false) => {
    const reply = data(params);
    if (!returned) reply[rows] = [];
    reply[field].collections[key] = { total, totalPages: Math.max(1, Math.ceil(total / 50)) };
    return reply;
  };
  test(title + ': a positive count and no rows is not a zero queue', async () => {
    for (const q of ['', '12', 'A+B & 茶 #?']) {
      const params = { ...view, q };
      if (!q) delete params.q;
      for (const total of [1, 250]) {
        const area = section(await render(params, make(params, total)), title);
        assert.ok(!area.includes(empty));
        assert.doesNotMatch(area, /No .*match the search|Page [234] of 1|Change the slot filter/);
        const first = target(area, 'Go to page 1');
        assert.deepEqual(first, { ...params, [param]: '1' });
        assert.ok(section(await render(first, make(first, total, true)), title).includes(identity));
      }
    }
  });
  test(title + ': first-page gap can reload; true zero is still empty', async () => {
    const first = { ...view, [param]: '1' };
    const gap = section(await render(first, make(first, 1)), title);
    assert.ok(!gap.includes(empty));
    assert.deepEqual(target(gap, 'Reload page'), first);
    const zero = section(await render(first, make(first, 0)), title);
    assert.ok(zero.includes(empty));
    assert.doesNotMatch(zero, /Reload page|Go to page/);
    const stale = section(await render(view, make(view, 0)), title);
    assert.ok(stale.includes(empty));
    assert.doesNotMatch(stale, /Page [234] of 1/);
    assert.deepEqual(target(stale, 'Go to page 1'), first);
    const mixed = make(view, 1);
    for (const [other, , otherField, otherKey] of lanes) {
      if (other !== param) mixed[otherField].collections[otherKey] = { total: 0, totalPages: 1 };
    }
    const onlyPositive = section(await render(view, mixed), title);
    assert.ok(!onlyPositive.includes(empty));
    assert.deepEqual(target(onlyPositive, 'Go to page 1'), first);
  });
  test(title + ': keep rows during count drift and ordinary pages independent', async () => {
    for (const total of [0, 1]) {
      const drift = section(await render(view, make(view, total, true)), title);
      assert.ok(drift.includes(identity));
      assert.doesNotMatch(drift, /Go to page|Reload page|Page [234] of 1/);
    }
    const single = make(view, 1);
    for (const [other, otherRows] of lanes) if (other !== param) single[otherRows] = [];
    single[rows] = data()[rows];
    const returned = section(await render(view, single), title);
    assert.ok(returned.includes(identity));
    assert.doesNotMatch(returned, /Go to page|Reload page|Page [234] of 1/);
    const normal = section(await render(view, data()), title);
    assert.deepEqual(target(normal, 'Next'), { ...view, [param]: String(Number(view[param]) + 1) });
    assert.deepEqual(target(normal, 'Previous'), { ...view, [param]: String(Number(view[param]) - 1) });
  });
}
