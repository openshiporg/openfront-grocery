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
    const first = key => (Array.isArray(params[key]) ? params[key][0] : params[key]) || '';
    const pageNumber = key => {
      const text = first(key).trim();
      return /^\d{1,6}$/.test(text) && Number(text) <= 100000 ? Number(text) || 1 : 1;
    };
    assert.deepEqual(calls, [{ search: first('q').trim(), routeView: first('routes'), routePage: pageNumber('routePage'),
      readyPage: pageNumber('readyPage'), slotPage: pageNumber('slotPage'), slotView: first('slots'), slotSort: first('slotSort') }]);
    return tree;
  };
}
const render = async (...args) => renderToStaticMarkup(await fixture()(...args));
function target(html, text) {
  const a = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '') === text);
  assert.ok(a, 'missing ' + text);
  const url = new URL(a[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  return Object.fromEntries(url.searchParams);
}

test('Retry re-enters all three queues with only applied parameters', async () => {
  for (const params of [view, { ...view, q: '茶 +?&/#%', routes: 'planning', slots: 'closed', slotSort: 'pressure' }, {}]) {
    for (const failure of [null, Error('offline')]) {
      const html = await render({ ...params, order: 'private', page: '7', returnTo: 'https://outside.invalid' }, failure);
      assert.match(html, /role="alert"/);
      const retry = target(html, 'Retry');
      assert.deepEqual(retry, params);
      const again = target(await render(retry, Error('still offline')), 'Retry');
      assert.deepEqual(again, params);
      const recovered = await render(again, data(params));
      assert.match(recovered, /#121.*#122/s);
      assert.doesNotMatch(recovered, /role="alert"/);
    }
  }
  await assert.rejects(render(view, null, false), /404/);
});

test('Retry does not invent missing page or filter values', async () => {
  for (const key of Object.keys(view)) {
    const params = { [key]: view[key] };
    assert.deepEqual(target(await render({ ...params, other: 'ignore' }, null), 'Retry'), params);
  }
});

test('Retry omits invalid fields on null and thrown reads, including duplicate or encoded markers', async () => {
  const screen = fixture();
  const marker = 'unused-contact@example.invalid';
  for (const key of Object.keys(view).filter(k => k !== 'q')) {
    const expected = { ...view };
    delete expected[key];
    for (const value of [marker, encodeURIComponent(marker), [marker, view[key]], '  ', '01x', 'OPEN', ' open ', 'constructor']) {
      for (const failure of [null, Error('offline')]) {
        const html = renderToStaticMarkup(await screen({ ...view, [key]: value, returnTo: marker }, failure));
        assert.deepEqual(target(html, 'Retry'), expected);
        assert.doesNotMatch(html, /unused-contact/);
      }
    }
  }
});

test('Retry canonicalizes supplied page values without inventing page one', async () => {
  const screen = fixture();
  for (const [raw, expected] of [[' 000001 ', '1'], [' 002 ', '2'], ['000003', '3'], ['100000', '100000'],
    ['0000001'], ['0'], ['-1'], ['100001'], ['1.0'], ['1e2'], ['+2'], ['%32'], ['']]) {
    const params = { readyPage: raw, routePage: raw, slotPage: raw };
    const html = renderToStaticMarkup(await screen(params, null));
    assert.deepEqual(target(html, 'Retry'), expected ? { readyPage: expected, routePage: expected, slotPage: expected } : {});
  }
});

test('Retry uses first applied values, supported choices and only the active part of search', async () => {
  const screen = fixture();
  const marker = 'ignored@example.invalid';
  for (const [routes, slots, slotSort] of [['open','all','date'], ['completed','pressure','pressure'], ['all','closed','capacity'], ['planning','open','date']]) {
    const expected = { ...view, routes, slots, slotSort, q: '茶 + &?#/%' };
    const params = Object.fromEntries(Object.entries(expected).map(([k,v]) => [k, [k === 'q' ? '  ' + v + '  ' : v, marker]]));
    assert.deepEqual(target(renderToStaticMarkup(await screen(params, null)), 'Retry'), expected);
  }
  for (const q of ['   ', 'x'.repeat(100) + marker]) {
    assert.deepEqual(target(renderToStaticMarkup(await screen({ q }, null)), 'Retry'), q.trim() ? { q: 'x'.repeat(100) } : {});
  }
});

test('an unrepresentable effective search has an explicit error, not a different Retry', async () => {
  const screen = fixture();
  for (const boundary of [' ', '\u3000', '\u00a0', '\t', '𠀀', '𝄞']) {
    const q = 'x'.repeat(99) + boundary + 'inactive@example.invalid';
    for (const failure of [null, Error('offline')]) {
      const html = renderToStaticMarkup(await screen({ ...view, q: [q, 'duplicate'] }, failure));
      assert.match(html, /role="alert"/);
      assert.match(html, /This search can’t be retried exactly/);
      assert.doesNotMatch(html, /Retry|href=|inactive|duplicate|proofReference/);
    }
  }
});

test('representable prefixes survive a parsed Retry and repeat without suffix or padding', async () => {
  const screen = fixture();
  for (const prefix of ['x'.repeat(98) + '𠀀', 'x'.repeat(98) + 'e\u0301', 'x'.repeat(99) + '�',
    'x'.repeat(99) + '茶', 'x'.repeat(100), 'x'.repeat(98) + ' z']) {
    const params = { ...view, q: ['  ' + prefix + 'inactive@example.invalid', 'duplicate'] };
    const first = target(renderToStaticMarkup(await screen(params, null)), 'Retry');
    assert.deepEqual(first, { ...view, q: prefix });
    assert.deepEqual(target(renderToStaticMarkup(await screen(first, Error('offline'))), 'Retry'), first);
    const recovered = renderToStaticMarkup(await screen(first, data(first)));
    assert.doesNotMatch(recovered, /Retry|inactive|duplicate|can’t be retried/);
    assert.match(recovered, /Order #123/);
  }
});

test('normal pagers target one queue only; same-email records keep their numbers', async () => {
  const html = await render(view, data());
  for (const [param, , , title, record] of lanes) {
    const section = html.split('<section').find(part => part.includes(title));
    assert.ok(section.includes(record));
    for (const [label, delta] of [['Next', 1], ['Previous', -1]]) {
      assert.deepEqual(target(section, label), { ...view, [param]: String(Number(view[param]) + delta) });
    }
  }
  assert.match(html, /#121.*#122/s);
  assert.match(html, /Order #123.*Order #124/s);
});
