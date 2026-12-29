const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const fs = require('node:fs');
const path = require('node:path');
const directory = '/dashboard/platform/products';
const view = { filter: 'published', sort: 'title', page: '2' };
const search = { ...view, q: 'OAT +&' };
const rows = ['one', 'two'].map(id => ({ id, title: 'Oat milk', handle: id, sku: 'OAT +&-' + id,
  priceCents: 300, pricingMethod: 'each', unitOfMeasure: 'each', status: 'published' }));
const list = (products, total) => ({ success: true, data: { products, total, all: total, published: total } });
const failure = { success: false, error: 'Offline' };

// Stable component identities for route redraws. No network or product commands.
function fixture() {
  let reply, allowed, options, calls;
  const modules = {
    'next/link': { default: ({ href, children }) => React.createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageProducts: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => React.createElement('section', null, p.header, p.children) },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: () => null },
    '@/components/ui/empty-state': { EmptyState: p => p.title },
    '@/features/platform/lib/platformProjections': { platformProjections: { merchandising: async () => ({ currencyCode: 'USD' }) } },
    '@/features/platform/lib/platformClient': { keystoneClient: async (query, variables) => {
      if (query.startsWith('query{ departments')) return options ? { success: true, data: {} } : failure;
      calls.push(variables);
      return reply;
    } },
    '../actions': { saveProductAction: assert.fail },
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
  return async (params, response, id, opts = true, access = true) => {
    reply = response; options = opts; allowed = access; calls = [];
    const route = load('@/app/dashboard/(admin)/platform/products/' + (id ? '[id]/' : '') + 'page');
    const page = await route.default({ searchParams: Promise.resolve(params), params: Promise.resolve({ id }) });
    const tree = await page.type(page.props);
    assert.equal(calls.length, 1);
    if (id) assert.deepEqual(calls[0], { id });
    else {
      assert.equal(calls[0].take, 50);
      assert.equal(calls[0].skip, (Number(params.page || 1) - 1) * 50);
      if (params.q) assert.equal(calls[0].where.AND[0].OR[1].sku.contains, params.q);
    }
    return tree;
  };
}
const render = async (...args) => renderToStaticMarkup(await fixture()(...args));
function link(html, label) {
  const a = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].find(m => m[2].replace(/<[^>]+>/g, '').includes(label));
  assert.ok(a, 'missing ' + label);
  const url = new URL(a[1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin, 'https://fixture.invalid');
  assert.equal(url.hash, '');
  return [url.pathname, Object.fromEntries(url.searchParams)];
}

test('same title, distinct SKUs: each opens its own product and retains the unsearched list', async () => {
  const html = await render(view, list(rows, 52));
  for (const row of rows) {
    const [target, params] = link(html, row.sku.replace('&', '&amp;'));
    assert.equal(target, directory + '/' + row.id);
    assert.deepEqual(params, view);
    const detail = await render(params, { success: true, data: { product: row } }, row.id);
    assert.ok(detail.includes('SKU ' + row.sku.replace('&', '&amp;')));
    assert.deepEqual(link(detail, 'Back to products'), [directory, view]);
  }
});

test('search text and arbitrary parameters stay out of detail and retry URLs', async () => {
  const html = await render({ ...search, returnTo: 'https://outside.invalid' }, list(rows, 52));
  const [target, params] = link(html, 'OAT +&amp;-two');
  assert.deepEqual([target, params], [directory + '/two', { filter: 'published', sort: 'title' }]);
  const bad = { q: 'secret', sort: 'private', filter: 'text', returnTo: 'https://outside.invalid' };
  assert.deepEqual(link(await render(bad, list(rows, 2)), 'OAT +&amp;-one'), [directory + '/one', {}]);
  assert.deepEqual(link(await render(bad, failure, 'one'), 'Retry'), [directory + '/one', {}]);
  for (const filter of ['draft', 'archived']) {
    assert.deepEqual(link(await render({ filter }, list(rows, 2)), 'OAT +&amp;-one'), [directory + '/one', { filter }]);
  }
});

test('failed detail and options reads preserve the safe return and retry', async () => {
  for (const response of [failure, { success: true, data: { product: rows[1] } }]) {
    const html = await render(view, response, 'two', false);
    assert.deepEqual(link(html, 'Retry'), [directory + '/two', view]);
    assert.deepEqual(link(html, 'Back to products'), [directory, view]);
  }
  await assert.rejects(render({}, { success: true, data: { product: null } }, 'gone'), /404/);
  await assert.rejects(render({}, failure, undefined, true, false), /404/);
});

test('failed and incomplete lists retry the applied search instead of reporting no matches', async () => {
  for (const response of [failure, list(null, 0), list([], undefined), list([], -1), list([], 51)]) {
    const html = await render(search, response);
    assert.match(html, /role="alert"/);
    assert.doesNotMatch(html, /No matching products|No products yet/);
    assert.deepEqual(link(html, 'Retry'), [directory, search]);
  }
});

test('only a genuinely empty stale page offers last-page navigation', async () => {
  const stale = await render({ ...search, page: '7' }, list([], 52));
  assert.doesNotMatch(stale, /Page 7 of 2|No matching products/);
  assert.deepEqual(link(stale, 'Go to page 2'), [directory, search]);
  assert.deepEqual(link(await render(search, list([], 0)), 'Go to page 1'), [directory, { ...search, page: '1' }]);
  for (const total of [50, 51, undefined]) {
    const html = await render(search, list(rows, total));
    assert.match(html, /OAT \+&amp;-two/);
    assert.doesNotMatch(html, /Go to page|role="alert"|Record pages|<output/);
  }
});

test('toolbar resets on applied search, sort or status, not refresh or paging', async () => {
  async function key(params) {
    const tree = await fixture()(params, list(rows, 52));
    const walk = n => Array.isArray(n) ? n.flatMap(walk) : n?.props ? [n, ...walk(n.props.children)] : [];
    return walk(tree).find(n => n.props.searchPlaceholder === 'Name, SKU or handle').key;
  }
  const current = await key(search);
  assert.equal(await key(search), current);
  assert.equal(await key({ ...search, page: '1' }), current);
  for (const change of [{ q: 'another' }, { filter: 'draft' }, { sort: 'updated' }]) {
    assert.notEqual(await key({ ...search, ...change }), current);
  }
});

test('normal empty, filtered empty, status navigation and pagination', async () => {
  assert.match(await render({}, list([], 0)), /No products yet/);
  assert.match(await render({ q: 'none' }, list([], 0)), /No matching products/);
  const html = await render(search, list(rows, 52));
  assert.deepEqual(link(html, 'Previous'), [directory, { ...search, page: '1' }]);
  assert.deepEqual(link(html, 'Drafts'), [directory, { q: search.q, filter: 'draft', sort: 'title' }]);
});
