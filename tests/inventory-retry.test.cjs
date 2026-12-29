const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const view = { page: '2', q: 'Milk', filter: 'expired', sort: 'product' };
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
    assert.equal(calls.length, 1);
    return tree;
  };
}

const screen = fixture();
const route = '/dashboard/platform/inventory';
async function retry(params, failure = Error('Read failed')) {
  const html = renderToStaticMarkup(await screen(params, failure));
  assert.match(html, /role="alert"/);
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].filter(m => m[2].replace(/<[^>]+>/g, '') === 'Retry');
  assert.equal(links.length, 1);
  const url = new URL(links[0][1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin + url.pathname, 'https://fixture.invalid' + route);
  assert.equal(url.hash, '');
  assert.equal(url.searchParams.size, new Set(url.searchParams.keys()).size);
  return Object.fromEntries(url.searchParams);
}

test('Inventory Retry keeps the applied view only across repeated failures', async () => {
  for (const filter of ['attention', 'expired', 'expiring', 'empty', 'all']) {
    for (const sort of ['expiry', 'quantity', 'product']) {
      const expected = { ...view, filter, sort, q: '茶 & +%?#' };
      const raw = Object.fromEntries(Object.entries(expected).map(([k, v]) => [k, [k === 'q' ? ' ' + v + ' ' : v, 'private']]));
      const next = await retry({ ...raw, proof: 'private', note: 'private', status: 'private', pageSize: '80', returnTo: '//outside.invalid' });
      assert.deepEqual(next, expected);
      assert.deepEqual(await retry(next, Error('Again')), expected);
    }
  }
  await assert.rejects(screen(view, null, false), /404/);
});

test('Explicit valid page numbers only', async () => {
  for (const [page, canonical] of [[' 000001 ', '1'], ['000002', '2'], ['100000', '100000'],
    ['0'], ['-1'], ['1e2'], ['+1'], ['2.0'], ['100001'], ['0000001'], [''], ['%32']]) {
    assert.deepEqual(await retry({ page: [page, '3'] }), canonical ? { page: canonical } : {});
  }
  assert.deepEqual(await retry({}), {});
});

test('Nonempty unknown views read all lots; absent or blank first values default to attention', async () => {
  for (const bad of [' expired ', 'EXPIRED', 'inactive@example.invalid', '%61ll', ' ', 'unknown']) {
    assert.deepEqual(await retry({ filter: [bad, 'expired'], sort: [bad, 'quantity'] }), { filter: 'all' });
  }
  assert.deepEqual(await retry({ filter: ['', 'all'], q: ['  ', 'private'], sort: ' product ' }), {});
  assert.deepEqual(await retry({ q: 'all', filter: 'all' }), { q: 'all', filter: 'all' });
  for (const filter of ['constructor', 'toString']) {
    const html = renderToStaticMarkup(await screen({ filter }, Error('Read failed')));
    assert.match(html, /can’t be retried exactly/);
    assert.doesNotMatch(html, /Retry/);
  }
});

test('Retry keeps exactly the representable search prefix', async () => {
  for (const q of ['x'.repeat(100), 'x'.repeat(98) + '𠀀', 'x'.repeat(99) + '�', 'x'.repeat(98) + ' z']) {
    assert.deepEqual(await retry({ q: ['  ' + q + 'inactive', 'other'] }), { q });
  }
});

test('No substitute Retry when URL conversion or trimming would change the read', async () => {
  for (const tail of [' ', '\t', '\u3000', '𠀀', '𝄞']) {
    const q = 'x'.repeat(99) + tail + 'inactive';
    const html = renderToStaticMarkup(await screen({ ...view, q }, Error('Read failed')));
    assert.match(html, /role="alert"/);
    assert.match(html, /This search can’t be retried exactly/);
    assert.doesNotMatch(html, /Retry|inactive|href="[^" ]*inventory/);
  }
});
