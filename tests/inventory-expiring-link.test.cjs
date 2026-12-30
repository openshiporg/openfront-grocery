const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const view = { page: '2', q: 'Milk', filter: 'expired', sort: 'product' };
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
const route = '/dashboard/platform/inventory';
const origin = 'https://fixture.invalid';
function destination(anchor) {
  const href = anchor.match(/href="([^"]+)"/);
  assert.ok(href);
  const url = new URL(href[1].replaceAll('&amp;', '&'), origin);
  assert.equal(url.origin + url.pathname, origin + route);
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  return Object.fromEntries(url.searchParams);
}

for (const [expired, expiring, tone] of [[3, 2, 'bg-destructive'], [3, 0, 'bg-destructive'], [0, 2, 'bg-amber-500'], [0, 0, 'bg-muted-foreground/40']]) {
  test('Expiry tile: ' + expired + ' expired and ' + expiring + ' upcoming', async () => {
    const reply = result(2, 0);
    reply.lotViewCounts = { expired, expiring, attention: expired + expiring, empty: 0, all: expired + expiring };
    for (const params of [{ ...view, q: 'Tea & Milk +?#' }, { page: '2', filter: 'all', sort: 'quantity' }]) {
      const html = renderToStaticMarkup(await screen(params, reply));
      const metrics = html.match(/<section aria-label="Summary metrics"[^>]*>(.*?)<\/section>/s)[1];
      const links = metrics.match(/<a [^>]*>.*?<\/a>/gs);
      assert.equal(links.length, expired ? 2 : 1);
      const [tile, adjacent] = links;
      assert.match(tile, /Expiring within 7 days/);
      assert.ok(tile.includes(tone));
      assert.ok(tile.includes('>' + expiring + '</div>'));
      assert.ok(tile.includes(expired + ' expired · '));
      const { page, ...context } = params;
      assert.deepEqual(destination(tile), { ...context, filter: 'expiring' });
      if (expired) {
        assert.match(adjacent, /Held or expired stock/);
        assert.deepEqual(destination(adjacent), { ...context, filter: 'expired' });
      }
      const tabs = html.match(/<nav aria-label="Lot state"[^>]*>(.*?)<\/nav>/s)[1].match(/<a [^>]*>.*?<\/a>/gs);
      for (const filter of ['expired', 'expiring']) {
        const tab = tabs.find(a => a.includes(filter === 'expired' ? 'Expired' : 'Expiring'));
        assert.deepEqual(destination(tab), { ...context, filter });
      }
    }
  });
}

test('No expiry tile on a failed or denied read', async () => {
  const html = renderToStaticMarkup(await screen(view, Error('Unavailable')));
  assert.doesNotMatch(html, /Summary metrics/);
  assert.match(html, /Retry/);
  await assert.rejects(screen(view, null, false), /404/);
});
