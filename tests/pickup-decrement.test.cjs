// Run from repository root: node --test tests/pickup-decrement.test.cjs
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

// Evaluate the real decrease button, including the handler and its request payload.
const path = 'features/platform/pickup/components/PickupOperationsClient.tsx'
const source = fs.readFileSync(path, 'utf8')
const label = source.indexOf('aria-label="Decrease capacity"')
const start = source.lastIndexOf('<button', label)
const end = source.indexOf('</button>', label)
assert.ok(start >= 0 && label > start && end > label)
const compiled = ts.transpileModule('const button = (' + source.slice(start, end + 9) + '); button', {
  fileName: path,
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText

async function click(maxOrders, currentOrders, isPending = false) {
  const updates = [], messages = []
  const button = vm.runInNewContext(compiled, {
    exports: {}, require(name) { assert.equal(name, 'react/jsx-runtime'); return require(name) },
    slot: { id: 'slot', maxOrders, currentOrders }, isPending,
    platformButton: () => '', Minus: () => null,
    runAction: (_, run) => run(), must: result => result,
    updatePickupSlotState: async data => { updates.push(data.maxOrders) },
    setMessage: message => messages.push(message),
  })
  assert.equal(button.type, 'button')
  if (!button.props.disabled) await button.props.onClick()
  return { disabled: button.props.disabled, updates, messages }
}

for (const [max, current] of [[1, 0], [4, 4], [3, 4]]) {
  test('no false reduction at ' + current + ' orders / ' + max + ' capacity', async () => {
    const result = await click(max, current)
    assert.deepEqual(result.updates, [])
    assert.deepEqual(result.messages, [])
    assert.equal(result.disabled, true)
  })
}
test('one available place still allows reduction to the current count', async () => {
  const result = await click(5, 4)
  assert.deepEqual(result.updates, [4])
  assert.equal(result.messages.length, 1)
})
test('pending actions still disable the control', async () => {
  assert.deepEqual((await click(5, 2, true)).updates, [])
})
