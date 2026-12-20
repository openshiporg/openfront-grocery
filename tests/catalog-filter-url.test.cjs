// Run from repository root: node --test tests/catalog-filter-url.test.cjs
const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fileName = 'features/storefront/modules/products/components/catalog-controls/index.tsx'
const { outputText, diagnostics } = ts.transpileModule(require('node:fs').readFileSync(fileName, 'utf8'), {
  fileName, reportDiagnostics: true,
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
})
assert.deepEqual(diagnostics, [])

// Drive the public controls and inspect the URL passed to Next without navigating.
function catalog(query) {
  const params = new URLSearchParams(query)
  const pushes = []
  const modules = {
    react: {
      useState: value => [value, () => {}], useEffect: () => {}, useRef: current => ({ current }),
      useTransition: () => [false, run => run()],
    },
    'react/jsx-runtime': require('react/jsx-runtime'), 'next/link': { default: 'a' },
    'next/navigation': {
      useRouter: () => ({ push: url => pushes.push(url) }), usePathname: () => '/products', useSearchParams: () => params,
    },
    'lucide-react': { Leaf: 'i', Search: 'i', SlidersHorizontal: 'i', X: 'i' },
    '../../../urban/UrbanPrimitives': { UrbanButton: 'button', UrbanSelect: 'select' },
  }
  const exports = {}
  Function('exports', 'require', outputText)(exports, id => modules[id])
  function act(search, predicate, event, input) {
    const nodes = []
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit)
      if (!node?.props) return
      nodes.push(node.props); visit(node.props.children)
    }
    visit(exports.default({
      departments: [{ id: 'aisle', name: 'In Stock', handle: 'in-stock' }],
      activeDepartment: params.get('department') || undefined,
      availability: params.get('availability') || undefined, search,
    }))
    nodes.find(predicate)[event](input)
    assert.equal(pushes.length, 1)
    const url = new URL(pushes[0], 'https://example.org')
    assert.equal(url.pathname, '/products'); assert.equal(url.searchParams.has('page'), false)
    assert.ok(url.searchParams.getAll('search').length <= 1)
    return Object.fromEntries(url.searchParams)
  }
  return {
    search: value => act(value, p => p.role === 'search', 'onSubmit', { preventDefault() {} }),
    aisle: () => act('', p => p.children === 'In Stock' && p.onClick, 'onClick'),
    reset: prefix => act('in-stock', p => p.name === `${prefix}-availability` && p.value === 'in-stock', 'onChange'),
  }
}

test('literal in-stock search is not an availability reset', () => {
  assert.deepEqual(catalog('page=4').search('in-stock'), { search: 'in-stock' })
})
test('trimmed search replaces an older term while keeping the selected filters', () => {
  assert.deepEqual(catalog('search=tea&department=produce&organic=true&availability=all&page=8').search(' in-stock '),
    { search: 'in-stock', department: 'produce', organic: 'true', availability: 'all' })
})
test('the in-stock aisle handle survives with a separate availability filter', () => {
  assert.deepEqual(catalog('department=bakery&availability=low-stock&page=3').aisle(),
    { department: 'in-stock', availability: 'low-stock' })
})
for (const prefix of ['desktop', 'sheet']) {
  test(`${prefix} default radio removes only availability and page`, () => {
    assert.deepEqual(catalog('search=in-stock&department=in-stock&availability=all&page=2').reset(prefix),
      { search: 'in-stock', department: 'in-stock' })
  })
}
test('empty search clears the old term and pagination', () => {
  assert.deepEqual(catalog('search=in-stock&page=2').search('   '), {})
})
test('reserved URL characters round-trip with sorting intact', () => {
  assert.deepEqual(catalog('sort=newest&page=2').search('tea + café & fruit'), { sort: 'newest', search: 'tea + café & fruit' })
})
test('repeated literal search parameters collapse to one updated term', () => {
  assert.deepEqual(catalog('search=tea&search=coffee&page=2').search('in-stock'), { search: 'in-stock' })
})
