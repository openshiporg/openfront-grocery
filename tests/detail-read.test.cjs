const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const product = { id: 'p1', title: 'Apple', handle: 'apple' };
const aisle = { id: 'd1', name: 'Fruit', handle: 'fruit', isActive: true };
function readers(response) {
  const modules = {
    react: { cache: fn => fn },
    './graphql': {
      storefrontGraphQL: async () => response,
      throwGraphQLErrors(errors) { if (errors?.length) throw new Error('GraphQL failure'); },
    },
  };
  function load(name) {
    const fileName = `features/storefront/lib/data/${name}.ts`;
    const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
      fileName, reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    });
    assert.deepEqual(diagnostics.map(d => d.code), []);
    const out = {};
    Function('exports', 'require', 'console', outputText)(out, id => modules[id] || {}, { error() {} });
    return out;
  }
  modules['./departmentImage'] = load('departmentImage');
  modules['./products'] = load('products');
  return { ...modules['./products'], ...load('departments') };
}
test('absent product data rejects instead of returning the route’s 404 sentinel', async () => {
  for (const data of [null, undefined, {}, { publicGroceryProduct: false }]) {
    await assert.rejects(readers({ data }).getProductByHandle('apple'), /product could not be loaded/i);
  }
});
test('a different product or incomplete identity cannot populate detail', async () => {
  for (const bad of [{ ...product, handle: 'pear' }, { ...product, id: null }, { ...product, title: null }]) {
    await assert.rejects(readers({ data: { publicGroceryProduct: bad } }).getProductByHandle('apple'));
  }
});
test('a malformed aisle list is not a confirmed empty result', async () => {
  for (const departments of [{}, [null], [aisle, aisle]]) {
    await assert.rejects(readers({ data: { departments } }).getDepartmentByHandle('fruit'), /aisle could not be loaded/i);
  }
});
test('wrong aisle or incomplete identity rejects', async () => {
  for (const bad of [{ ...aisle, handle: 'other' }, { ...aisle, name: null }, { ...aisle, id: '' }]) {
    await assert.rejects(readers({ data: { departments: [bad] } }).getDepartmentByHandle('fruit'));
  }
});
test('explicitly missing product and empty aisle still return null', async () => {
  const api = readers({ data: { publicGroceryProduct: null, departments: [] } });
  assert.equal(await api.getProductByHandle('apple'), null);
  assert.equal(await api.getDepartmentByHandle('fruit'), null);
});
test('valid projections retain product normalization and uploaded aisle image', async () => {
  const api = readers({ data: { publicGroceryProduct: product, departments: [{ ...aisle, image: { url: '/fruit.jpg' } }] } });
  assert.equal((await api.getProductByHandle(' apple ')).name, 'Apple');
  assert.equal((await api.getDepartmentByHandle('fruit')).imageUrl, '/fruit.jpg');
});
test('GraphQL errors take precedence over partial data', async () => {
  const api = readers({ data: { publicGroceryProduct: null, departments: [] }, errors: [{}] });
  await assert.rejects(api.getProductByHandle('apple'), /GraphQL failure/);
  await assert.rejects(api.getDepartmentByHandle('fruit'), /GraphQL failure/);
});
