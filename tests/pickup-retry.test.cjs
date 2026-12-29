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
    assert.equal(calls.length, 1);
    return tree;
  };
}

function retry(html) {
  assert.match(html, /role="alert"/);
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].filter(m => m[2].replace(/<[^>]+>/g, '') === 'Retry');
  assert.equal(links.length, 1);
  const url = new URL(links[0][1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  return Object.fromEntries(url.searchParams);
}

test('Pickup Retry keeps only applied Pickup context across repeated failures', async () => {
  const screen = fixture();
  for (const [slots, slotSort] of [['open', 'capacity'], ['closed', 'pressure'], ['all', 'date'], ['pressure', 'date']]) {
    const expected = { ...view, q: '星 & +?# %', slots, slotSort };
    const raw = Object.fromEntries(Object.entries(expected).map(([key, value]) => [key, [key === 'q' ? '  ' + value + '  ' : value, 'private']]));
    const params = { ...raw, page: '9', pageSize: '90', proofReference: 'private', phone: 'private', routes: 'private', returnTo: '//outside.invalid' };
    const first = retry(renderToStaticMarkup(await screen(params, Error('offline'))));
    assert.deepEqual(first, expected);
    const again = retry(renderToStaticMarkup(await screen(first, null)));
    assert.deepEqual(again, expected);
    const html = renderToStaticMarkup(await screen(again, data(again)));
    assert.match(html, /#121.*#122/s);
    assert.doesNotMatch(html, /Retry|private|outside/);
  }
  await assert.rejects(screen(view, null, false), /404/);
});

test('Retry canonicalizes explicit pages and omits invalid or absent values', async () => {
  const screen = fixture();
  for (const [raw, value] of [[' 000001 ', '1'], [' 002 ', '2'], ['000003', '3'], ['100000', '100000'],
    ['0'], ['-1'], ['100001'], ['0000001'], ['1e2'], ['+1'], ['%32'], ['2.0'], ['']]) {
    const params = { arrivalPage: raw, stagedPage: raw, slotPage: raw };
    assert.deepEqual(retry(renderToStaticMarkup(await screen(params, null))), value ? { arrivalPage: value, stagedPage: value, slotPage: value } : {});
  }
  assert.deepEqual(retry(renderToStaticMarkup(await screen({}, null))), {});
});

test('inactive first values do not forward markers or promote duplicates', async () => {
  const screen = fixture();
  for (const key of ['slots', 'slotSort', 'arrivalPage', 'stagedPage', 'slotPage']) {
    for (const bad of ['inactive@example.invalid', 'inactive%40example.invalid', 'OPEN', ' open ', ' date ', 'constructor', key === 'slots' ? 'capacity' : 'closed']) {
      const expected = { ...view };
      delete expected[key];
      const html = renderToStaticMarkup(await screen({ ...view, [key]: [bad, view[key]] }, null));
      assert.deepEqual(retry(html), expected);
      assert.doesNotMatch(html, /inactive/);
    }
  }
});

test('search retains exactly the active representable prefix, never padding or suffix', async () => {
  const screen = fixture();
  for (const prefix of ['x'.repeat(100), 'x'.repeat(98) + '𠀀', 'x'.repeat(99) + '�', 'x'.repeat(98) + 'e\u0301', 'x'.repeat(98) + ' z']) {
    const params = { q: ['  ' + prefix + 'inactive', 'duplicate'] };
    assert.deepEqual(retry(renderToStaticMarkup(await screen(params, null))), { q: prefix });
  }
  assert.deepEqual(retry(renderToStaticMarkup(await screen({ q: ['   ', 'duplicate'] }, null))), {});
});

test('an unrepresentable effective search gives an explicit error without a different Retry', async () => {
  const screen = fixture();
  for (const tail of [' ', '\t', '\u3000', '\u00a0', '𠀀', '𝄞']) {
    const q = 'x'.repeat(99) + tail + 'inactive';
    for (const failure of [null, Error('offline')]) {
      const html = renderToStaticMarkup(await screen({ ...view, q }, failure));
      assert.match(html, /role="alert"/);
      assert.match(html, /This search can’t be retried exactly/);
      assert.doesNotMatch(html, /href=|Retry|inactive|<form/);
    }
  }
});
