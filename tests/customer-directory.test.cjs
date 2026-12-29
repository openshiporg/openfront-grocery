const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { renderToStaticMarkup } = require('react-dom/server');
const read = require('node:fs').readFileSync;
const path = '/dashboard/platform/customers';
const view = { filter: 'with_orders', sort: 'name', page: '2' };
const search = { ...view, q: 'Lee & Co+' };
const rows = ['a', 'b'].map(id => ({ id, name: 'Lee & Co+', email: id + '@example.invalid', orderCount: 1, shoppingListCount: 0 }));
function result(users, total, page = 1) {
  return { users, totalCustomers: total, hiddenCustomers: 0, allCustomers: total,
    pagination: { page, pageSize: 50, collections: { users: { total, totalPages: Math.max(1, Math.ceil(total / 50)) } } } };
}

// Real gated directory and detail screens; only synthetic reads, no command execution.
async function screen(params, response, id, allowed = true) {
  const calls = [];
  const inert = () => null;
  const modules = {
    'next/link': { default: ({ href, children }) => require('react').createElement('a', { href }, children) },
    'next/navigation': { notFound: () => { throw Error('404'); }, redirect: href => { throw Error(href); } },
    '@/features/dashboard/actions': { getAuthenticatedUser: async () => ({ success: true, data: { authenticatedItem: { role: { canManageUsers: allowed } } } }) },
    '@/features/dashboard/components/PageContainer': { PageContainer: p => require('react').createElement('main', null, p.header, p.children) },
    '@/features/dashboard/components/ViewerTime': { ViewerTime: inert },
    '@/components/ui/empty-state': { EmptyState: p => p.title },
    '@/features/platform/components/TaskButton': { TaskButton: inert },
    '@/features/platform/customers/components/ProvisionCustomerForm': { ProvisionCustomerForm: inert },
    '@/features/platform/lib/taskActions': { setCustomerHiddenTask: assert.fail },
    '@/features/platform/lib/platformClient': { keystoneClient: async (_, variables) => {
      calls.push(variables);
      return response;
    } },
    '@/features/platform/lib/platformProjections': { platformProjections: { customers: async (...args) => {
      calls.push(args);
      if (response instanceof Error) throw response;
      return response;
    } } },
  };
  function load(key) {
    if (key === './customerDirectoryLinks') key = '@/features/platform/customers/screens/customerDirectoryLinks';
    if (key in modules) return modules[key];
    if (!key.startsWith('@/') && !key.startsWith('./')) return require(key);
    const root = key.replace(/^@\//, '').replace(/^\.\//, 'features/platform/components/');
    const fileName = root + (require('node:fs').existsSync(root + '.tsx') ? '.tsx' : '.ts');
    const { outputText } = ts.transpileModule(read(fileName, 'utf8'), { fileName,
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } });
    const out = {};
    Function('exports', 'require', outputText)(out, load);
    return modules[key] = out;
  }
  const route = load('@/app/dashboard/(admin)/platform/customers/' + (id ? '[id]/' : '') + 'page');
  const page = await route.default({ searchParams: Promise.resolve(params), params: Promise.resolve({ id }) });
  const tree = await page.type(page.props);
  assert.deepEqual(calls, id ? [{ id }] : [[Number(params.page || 1) || 1, 50, params.q || '', '', params.filter || 'all', params.sort || 'newest']]);
  return tree;
}
const render = async (...args) => renderToStaticMarkup(await screen(...args));
function link(html, label, index = 0) {
  const links = [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)].filter(m => m[2].replace(/<[^>]+>/g, '').startsWith(label));
  assert.ok(links[index], 'missing ' + label);
  const url = new URL(links[index][1].replaceAll('&amp;', '&'), 'https://fixture.invalid');
  assert.equal(url.origin, 'https://fixture.invalid');
  return [url.pathname, Object.fromEntries(url.searchParams)];
}
const record = row => ({ success: true, data: { groceryPlatformCustomer: { ...row, recentOrders: [] } } });

test('only applied search, tab or sort changes reset the toolbar draft', async () => {
  const key = async params => {
    const tree = await screen(params, result(rows, 52, Number(params.page)));
    const walk = node => Array.isArray(node) ? node.flatMap(walk) : node?.props ? [node, ...walk(node.props.children)] : [];
    return walk(tree).find(node => node.props.searchPlaceholder === 'Name or email').key;
  };
  const current = await key(search);
  assert.equal(await key({ ...search, page: '1' }), current);
  for (const change of [{ q: 'other' }, { filter: 'all' }, { sort: 'oldest' }]) {
    assert.notEqual(await key({ ...search, ...change }), current);
  }
});

test('failed reads retry the applied directory, never a false empty or first page', async () => {
  for (const bad of [Error('offline'), null, {}, result(null, 0, 2), result([], 52, 2), result([], -1, 2),
    result([], 0, 1), result([], 0.5, 2), { ...result([], 0, 2), totalCustomers: 1 },
    { ...result([], 0, 2), pagination: { ...result([], 0, 2).pagination, pageSize: 5 } },
    { ...result([], 0, 2), pagination: { ...result([], 0, 2).pagination, collections: { users: { total: 0, totalPages: 3 } } } }]) {
    const html = await render(search, bad);
    assert.match(html, /role="alert"/);
    assert.doesNotMatch(html, /No customers yet|No matching customers/);
    assert.deepEqual(link(html, 'Retry'), [path, search]);
  }
});

test('stale page offers the last valid page, not a claim of no matches', async () => {
  const html = await render({ ...search, page: '8' }, result([], 52, 8));
  assert.doesNotMatch(html, /Page 8 of 2|No matching customers/);
  assert.deepEqual(link(html, 'Go to page 2'), [path, search]);
});

test('empty store, filtered and hidden are distinct; denied staff do not reach the list', async () => {
  assert.match(await render({}, result([], 0)), /No customers yet/);
  assert.match(await render({}, { ...result([], 0), hiddenCustomers: 2 }), /No visible customers/);
  assert.match(await render({ q: search.q }, result([], 0)), /No matching customers/);
  assert.match(await render({ filter: 'hidden' }, result([], 0)), /No hidden customers/);
  await assert.rejects(render({}, null, null, false), /404/);
});

test('same-name rows open their own IDs and return to the same unsearched list', async () => {
  const html = await render(view, result(rows, 52, 2));
  assert.deepEqual(link(html, 'Previous'), [path, { ...view, page: '1' }]);
  for (const [index, row] of rows.entries()) {
    const [target, params] = link(html, 'View customer', index);
    assert.equal(target, path + '/' + row.id);
    assert.deepEqual(params, view);
    const detail = await render(params, record(row), row.id);
    assert.ok(detail.includes(row.email));
    assert.deepEqual(link(detail, 'Back to customers'), [path, view]);
    const failed = await render(params, { success: false }, row.id);
    assert.deepEqual(link(failed, 'Retry'), [target, view]);
    assert.deepEqual(link(failed, 'Back to customers'), [path, view]);
  }
});

test('search stays on directory links, never in a detail location or return parameter', async () => {
  const html = await render({ ...search, other: 'private' }, result(rows, 52, 2));
  assert.deepEqual(link(html, 'Previous'), [path, { ...search, page: '1' }]);
  const [target, params] = link(html, 'View customer');
  assert.equal(target, path + '/a');
  assert.deepEqual(params, { filter: view.filter, sort: view.sort, searched: '1' });
  assert.deepEqual(link(await render(params, record(rows[0]), 'a'), 'Customers without search'), [path, { filter: view.filter, sort: view.sort }]);
  const unsafe = { filter: 'private', sort: 'private', page: '123private', q: 'secret', returnTo: 'https://outside.invalid' };
  assert.deepEqual(link(await render(unsafe, result(rows, 2)), 'View customer'), [path + '/a', { searched: '1' }]);
  assert.deepEqual(link(await render({ filter: 'hidden', sort: 'oldest' }, result(rows, 2)), 'View customer'), [path + '/a', { filter: 'hidden', sort: 'oldest' }]);
  assert.deepEqual(link(await render(unsafe, record(rows[0]), 'a'), 'Customers without search'), [path, {}]);
});

test('legacy detail search always drops the dependent page on Back and Retry', async () => {
  const safe = { filter: view.filter, sort: view.sort };
  for (const marker of [{}, { searched: '0' }, { searched: '1' }, { searched: 'false' }]) {
    const legacy = { ...search, ...marker, returnTo: '//outside.invalid' };
    for (const reply of [record(rows[0]), { success: false }]) {
      const html = await render(legacy, reply, 'a');
      assert.deepEqual(link(html, 'Customers without search'), [path, safe]);
      if (!reply.success) assert.deepEqual(link(html, 'Retry'), [path + '/a', { ...safe, searched: '1' }]);
    }
  }
  assert.deepEqual(link(await render({ ...view, q: '  ' }, record(rows[0]), 'a'), 'Back to customers'), [path, view]);
  await assert.rejects(render(view, record(rows[0]), 'a', false), /404/);
});

test('keep returned customer identities and toolbar without contradictory counts or pager', async () => {
  const reversed = [...rows].reverse();
  const full = result(reversed, 52, 2);
  for (const reply of [...[51, 50, 0, -1, 52.5, '53', null].map(n => result(reversed, n, 2)),
    { ...full, pagination: undefined }, { ...full, totalCustomers: 0 },
    { ...full, pagination: { ...full.pagination, pageSize: 1 } }, result(reversed, 52, 1)]) {
    const html = await render(search, reply);
    assert.doesNotMatch(html, /role="alert"|Record pages|matching customers|Go to page|No customers yet/);
    assert.match(html, /name="q"/);
    for (const [index, row] of reversed.entries()) assert.equal(link(html, 'View customer', index)[0], path + '/' + row.id);
  }
});
