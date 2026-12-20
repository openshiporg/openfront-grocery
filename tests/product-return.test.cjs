const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const product = { id: 'id', handle: 'apple', name: 'Apple', department: { name: 'Fruit', handle: 'fruit' } };
const load = (path, deps = {}) => {
  const fileName = `features/storefront/${path}`;
  const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
    fileName, reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.deepEqual(diagnostics, []);
  const out = {};
  Function('exports', 'require', outputText)(out, key => {
    if (key === 'react/jsx-runtime') return require(key);
    if (key.endsWith('/catalogPagination')) return pagination;
    return deps[key] || {};
  });
  return out;
};
const pagination = load('lib/catalogPagination.ts');
const card = load('modules/urban/UrbanProductCard.tsx', {
  react: { useState: value => [value] }, 'next/link': { default: 'a' },
  '../market/MarketBasket': { useMarketBasket: () => ({}) },
  './UrbanPrimitives': { formatUnit: () => '', formatMoney: () => '' },
});
const grid = load('modules/urban/UrbanProductGrid.tsx', { './UrbanProductCard': card });
const { ProductsPage } = load('screens/ProductsPage.tsx', {
  '@/features/storefront/lib/data/products': { getProductsList: async () => ({ products: [product], count: 120 }) },
  '@/features/storefront/lib/data/departments': { getAllDepartments: async () => ({ departments: [] }) },
  '@/features/storefront/modules/urban/UrbanProductGrid': grid,
});
const { ProductPage } = load('screens/ProductPage.tsx', {
  '../lib/data/products': { getProductByHandle: async () => product },
  '../lib/data/user': { getUser: async () => null }, '../lib/data/lists': { getShoppingLists: async () => [] },
  '../lib/nutritionFacts': { nutritionFacts: () => null },
  '../modules/urban/UrbanPrimitives': { UrbanBreadcrumb: 'nav', perUnitLabel: () => '' },
});
function find(node, type) {
  if (Array.isArray(node)) return node.flatMap(child => find(child, type));
  if (!node?.props) return [];
  if (node.type === type) return [node.props];
  if (node.type === grid.default || node.type === card.default) return find(node.type(node.props), type);
  return find(node.props.children, type);
}
async function shop(searchParams) {
  const detail = await ProductPage({ params: Promise.resolve({ slug: 'apple' }), searchParams: Promise.resolve(searchParams) });
  const [{ items }] = find(detail, 'nav');
  assert.equal(items[2].href, '/departments/fruit');
  return items[1].href;
}
for (const params of [{ page: '3' }, { sort: 'newest', organic: 'true', page: '2' },
  { department: 'fruit', search: 'café & tea + #1', availability: 'all', page: '4' }, {}]) {
  test(`image and title return to catalog ${JSON.stringify(params)}`, async () => {
    const catalog = await ProductsPage({ params: Promise.resolve({}), searchParams: Promise.resolve(params) });
    const links = find(catalog, 'a');
    assert.equal(links.length, 2);
    for (const { href } of links) {
      const target = new URL(href, 'https://example.org');
      assert.equal(target.pathname, '/products/apple');
      const back = new URL(await shop(Object.fromEntries(target.searchParams)), target.origin);
      assert.equal(back.pathname, '/products');
      assert.deepEqual(Object.fromEntries(back.searchParams), params);
    }
  });
}
test('direct detail drops unrelated keys and never uses an arbitrary return path', async () => {
  assert.equal(await shop({ returnTo: '//example.org', token: 'private', page: '0' }), '/products');
});
test('only scalar catalog fields return, with reserved characters encoded', async () => {
  assert.equal(await shop({ department: ['x','y'], search: 'x&next=/a', page: ['3','4'] }), '/products?search=x%26next%3D%2Fa');
});
test('noncatalog cards keep clean links', () => {
  const links = find(card.default({ product }), 'a');
  assert.deepEqual(links.map(link => link.href), ['/products/apple', '/products/apple']);
});
