const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
// Runs the real source from the repository root; every import it uses is a port here.
function load(file, ports = {}, globals = {}) {
  const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(file, 'utf8'), { fileName: file, reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true } })
  assert.deepEqual(diagnostics, [])
  const out = {}
  const any = new Proxy({}, { get: (_, key) => key === '__esModule' ? true : key === 'default' ? 'default' : String(key) })
  Function('exports', 'require', ...Object.keys(globals), outputText)(out, id => ports[id] ?? (id === 'react/jsx-runtime' ? require(id) : any), ...Object.values(globals))
  return out
}
const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n?.props ? [n, ...nodes(n.props.children)] : []
const text = n => Array.isArray(n) ? n.map(text).join('') : n?.props ? text(n.props.children) : n == null || typeof n === 'boolean' ? '' : String(n)
function hooks() { const s = []; let i = 0
  return { start() { i = 0 }, react: { useState(v) { const k = i++; if (!(k in s)) s[k] = typeof v === 'function' ? v() : v; return [s[k], n => { s[k] = typeof n === 'function' ? n(s[k]) : n }] },
    useTransition: () => [false, fn => fn()], useEffect() {}, useRef: v => ({ current: v }), useId: () => 'id', useActionState: (_a, v) => [v, 'action', false] } } }

function desk(result = { ok: true, data: {} }, waitingOrders = []) {
  const h = hooks(), sent = []
  let refreshed = 0
  const View = load('features/platform/pickup/components/PickupOperationsClient.tsx', { react: h.react,
    'next/navigation': { useRouter: () => ({ refresh() { refreshed++ } }) },
    '@/features/platform/components/PlatformPrimitives': new Proxy({}, { get: (_, k) => ['platformButton', 'platformHref'].includes(k) ? () => '' : String(k) }),
    '@/features/platform/pickup/actions': { completePickupOrderHandoff: async input => { sent.push(input); if (result instanceof Error) throw result; return result } } }).default
  const order = (id, n) => ({ id, displayId: n, email: 'a@example.test', status: 'packed', metadata: {} })
  const props = { slots: [], clock: null, parkingSpots: [], occupiedSpotIds: [], waitingOrders, readyOrders: [order('one', 41), order('two', 42)], waitingTotal: 0, readyTotal: 2, slotTotal: 0, search: '', slotView: 'all', slotSort: 'date', params: {} }
  const render = () => { h.start(); return View(props) }
  const button = name => nodes(render()).find(n => n.type === 'button' && (n.props['aria-label'] === name || text(n) === name))
  return { sent, button, page: () => text(render()), refreshed: () => refreshed, click: async name => { const b = button(name); assert.ok(b, 'button: ' + name); await b.props.onClick(); await new Promise(setImmediate) } }
}
test('staff hand a staged order to a customer who never checked in, after confirming', async () => {
  const d = desk()
  await d.click('Hand off order #42 at the counter')
  assert.deepEqual(d.sent, [], 'the first click sends nothing')
  await d.click('Confirm handoff')
  assert.deepEqual(d.sent, [{ orderId: 'two' }])
  assert.match(d.page(), /Completed counter handoff for order #42/)
  assert.equal(d.refreshed(), 1)
  assert.equal(d.button('Confirm handoff'), undefined)
})
test('Keep staged closes the question without a handoff', async () => {
  const d = desk()
  await d.click('Hand off order #41 at the counter'); await d.click('Keep staged')
  assert.deepEqual(d.sent, []); assert.equal(d.button('Confirm handoff'), undefined)
})
test('a refused handoff shows the server reason and can be tried again', async () => {
  const d = desk({ ok: false, error: 'Payment is not settled' })
  await d.click('Hand off order #41 at the counter'); await d.click('Confirm handoff')
  assert.match(d.page(), /Payment is not settled/); assert.doesNotMatch(d.page(), /Completed counter/)
  assert.ok(d.button('Confirm handoff'))
  assert.equal(d.refreshed(), 1, 'the queue is read again')
})
test('a lost reply names the order, claims nothing and reads the queue again', async () => {
  const d = desk(new Error('Failed to fetch'))
  await d.click('Hand off order #42 at the counter'); await d.click('Confirm handoff')
  assert.match(d.page(), /handoff of order #42 could not be confirmed/); assert.doesNotMatch(d.page(), /Completed counter/)
  assert.equal(d.sent.length, 1); assert.equal(d.refreshed(), 1)
})
test('a checked-in customer is still handed off with one click', async () => {
  const d = desk(undefined, [{ id: 'car', displayId: 40, email: 'c@example.test', status: 'packed', metadata: { parkingSpotNumber: 'A1' } }])
  await d.click('Complete handoff')
  assert.deepEqual(d.sent, [{ orderId: 'car' }]); assert.match(d.page(), /Completed curbside handoff for order #40/)
})
