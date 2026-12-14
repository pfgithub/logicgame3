import test from 'node:test'
import assert from 'node:assert/strict'
import { point, trace, initial, pinMap, network, paint, bundle, footprint, box } from './grid.mjs'
import { levels } from './levels.mjs'
import { verify, compile } from './engine.mjs'

test('a wire ending mid-span drives all branches with the OR of every source', () => {
  const s = levels[0],
    d = initial(s, true),
    pins = pinMap(s, d, {})
  paint(d, pins, [trace('B', point(0, -3))])
  assert.equal(network(d, pins).degree.get('0,-3'), 3)
  assert.deepEqual(verify(s, d, {}).table, [0, 1, 1, 1])
  d.ports.B = point(12, 10)
  network(d, pinMap(s, d, {}))
  assert.deepEqual(verify(s, d, {}).table, [0, 1, 1, 1])
  d.traces.pop()
  network(d, pins)
  assert.equal(d.wires.Y, 'A')
})
test('crossings stay separate and a joined net can feed a NOT', () => {
  const s = { ins: ['A', 'B'], outs: ['X', 'Y'] }
  const d = initial(s)
  d.ports = { A: point(-4, 0), B: point(0, -4), X: point(4, 0), Y: point(0, 4) }
  const pins = pinMap(s, d, {})
  paint(d, pins, [trace('A', 'X')])
  paint(d, pins, [trace('B', 'Y')])
  network(d, pins)
  assert.deepEqual(d.wires, { X: 'A', Y: 'B' })
  const n = initial(levels[1])
  n.nodes.push({ id: 'g', type: 'NOT', x: 0, y: 0 })
  const p = pinMap(levels[1], n, {})
  for (const t of [trace('A', 'g.A'), trace('B', 'g.A'), trace('g.Y', 'Y')]) paint(n, p, [t])
  network(n, p)
  assert.deepEqual(verify(levels[1], n, {}).table, [1, 0, 0, 0])
})
test('placement preserves the full nested bounding box and nonstandard pin offsets', () => {
  const s = levels[0],
    d = initial(s, true)
  d.ports.B = point(-1, 9)
  d.nodes.push({ id: 'g', x: 20, y: 10, type: 'NOT' })
  const f = footprint(s, d, {}),
    lib = { one: { shape: f, ins: s.ins, outs: s.outs } }
  const parent = initial(s)
  const n = { id: 'n', type: 'one', x: 0, y: 0 }
  parent.nodes.push(n)
  const p = pinMap(s, parent, lib)
  assert.equal(p['n.B'].x - p['n.A'].x, 7)
  assert.equal(p['n.B'].y - p['n.A'].y, 12)
  const b = box(n, lib)
  assert.equal(b.right - b.left, f.w)
  assert.ok(f.w >= 34)
  n.r = 1
  assert.equal(box(n, lib).bottom - box(n, lib).top, f.w)
  assert.equal(pinMap(s, parent, lib)['n.B'].x, -p['n.B'].y)
})
test('one brush stroke connects eight independent data lanes', () => {
  const bus = (k) => Array.from({ length: 8 }, (_, i) => k + i)
  const s = { ins: bus('D'), outs: bus('Q') },
    d = initial(s)
  for (const k of s.outs) d.ports[k].y += 3
  const pins = pinMap(s, d, {})
  paint(d, pins, bundle('D0', 'Q0', pins, 8))
  network(d, pins)
  const vm = compile(s, d, {})
  for (let x = 0; x < 256; x++) assert.equal(vm.run(x), x)
})
test('the parallel brush can also address a stack of separate NOT gates', () => {
  const bus = (k) => Array.from({ length: 8 }, (_, i) => k + i)
  const s = { ins: bus('D'), outs: bus('Q') },
    d = initial(s)
  d.nodes = s.ins.map((name, i) => ({ id: 'g' + i, type: 'NOT', x: 0, y: d.ports[name].y }))
  const pins = pinMap(s, d, {})
  paint(d, pins, bundle('D0', 'g0.A', pins, 8))
  paint(d, pins, bundle('g0.Y', 'Q0', pins, 8))
  network(d, pins)
  const vm = compile(s, d, {})
  for (let x = 0; x < 256; x++) assert.equal(vm.run(x), 255 - x)
})
