import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, verify, analyze } from './engine.mjs'
import {
  setLampArea,
  bounds,
  repeatPart,
  place,
  point as p,
  initial,
  layout,
  empty,
  key,
  paint,
  expand,
} from './grid.mjs'
import { traceFeedback } from './diagnostics.mjs'
import { byName } from './levels.mjs'
import { value } from './render.mjs'
import { arrangeLamps, physicalPanel } from './panels.mjs'

const simple = { ins: ['A'], outs: ['Y'], fn: (x) => 1 - x, name: 'INV' }
function wire(s, d, lib, ...turns) {
  const next = paint(d, layout(s, d, lib), [expand(turns)])
  next.wires = layout(s, next, lib).wires
  return next
}
const gate = (type, x = 0, y = 0, id = 'g') => ({ id, x, y, type })
// A touches the NOT's input and the NOT's output touches Y. No wire needed.
function inverter() {
  const d = { ...empty(), ports: { A: p(-1, 0), Y: p(1, 0) }, nodes: [gate('NOT')] }
  d.wires = layout(simple, d, {}).wires
  return verify(simple, d, {})
}

test('feedback follows the gate through an insulated crossing and ignores downstream branches', () => {
  let d = { ...empty(), ports: { A: p(1, -1), Y: p(1, 1) }, nodes: [gate('NOT')] }
  d = wire(simple, d, {}, p(1, -1), p(1, 1))
  d = wire(simple, d, {}, p(0, 0), p(3, 0), p(3, 3), p(-2, 3), p(-2, 0), p(0, 0))
  d = wire(simple, d, {}, p(0, 3), p(0, 5))
  assert.throws(() => compile(simple, d, {}), /Feedback/)
  const path = traceFeedback(layout(simple, d, {})).map(key)
  assert.equal(path.length, 16)
  assert.ok(path.includes('1,0'))
  assert.ok(!path.includes('1,1') && !path.includes('0,4'))
  d.nodes[0].type = 'DELAY'
  const board = layout(simple, d, {})
  assert.deepEqual(traceFeedback(board), [])
  compile(simple, { ...d, wires: board.wires }, {})
})

test('a real loop inside a folded chip is traced through both terminals', () => {
  const lib = { inv: inverter() }
  const s = { ins: [], outs: [] }
  const d = wire(
    s,
    { ...empty(), nodes: [gate('inv')] },
    lib,
    p(1, 0),
    p(2, 0),
    p(2, 2),
    p(-2, 2),
    p(-2, 0),
    p(-1, 0),
  )
  assert.throws(() => compile(s, d, lib), /Feedback/)
  const path = traceFeedback(layout(s, d, lib))
  assert.equal(path.filter((v) => v.inside).length, 3)
  assert.ok(path.some((v) => v.type === 'NOT'))
})
test('feedback through an unrelated folded input is not reported', () => {
  const split = { name: 'pair', ins: ['A', 'B'], outs: ['X', 'Y'], fn: (x) => x }
  const lib = { pair: verify(split, { nodes: [], wires: { X: 'A', Y: 'B' } }, {}) }
  const vm = compile(
    simple,
    { nodes: [gate('pair')], wires: { 'g.A': 'A', 'g.B': 'g.X', Y: 'g.Y' } },
    lib,
  )
  assert.equal(vm.run(1), 1)
})
test('a probe lamp on a branch reads the track and stays live in a folded copy', () => {
  const spec = { ...simple, fn: (x) => x }
  let d = wire(spec, { ...empty(), ports: { A: p(-2, 0), Y: p(2, 0) } }, {}, p(-2, 0), p(2, 0))
  d.nodes.push(gate('LAMP', 0, 1))
  d = wire(spec, d, {}, p(0, 0), p(0, 1))
  const lib = { test: verify(spec, d, {}) }
  assert.equal(compile(spec, d, {}).operations, 0)
  const pair = { ...empty(), ports: { A: p(-3, 0), Y: p(3, 0) }, nodes: [gate('test')] }
  const board = layout(spec, pair, lib)
  const vm = compile(spec, { ...pair, wires: board.wires }, lib)
  for (const bit of [1, 0, 1]) {
    vm.run(bit)
    assert.equal(value(board.lamps[0], vm), !!bit)
  }
  d.nodes.push(gate('LAMP', 1, 1, 'b'))
  assert.equal(layout(spec, d, {}).lamps.length, 2)
})
test('objective lamps are spaced, ordered physically and can be supplied by chips', () => {
  const s = byName.BAR,
    d = initial(s)
  assert.deepEqual(
    layout(s, d, {}).lamps.map((v) => [v.x, v.y]),
    [
      [3, 0],
      [6, 0],
      [9, 0],
    ],
  )
  ;[d.ports.L0, d.ports.L2] = [d.ports.L2, d.ports.L0]
  assert.deepEqual(physicalPanel(s, d).cells, ['L2', 'L1', 'L0'])
  d.ports.L2.y++
  assert.match(analyze(s, d, {}).error, /Align/)
  const single = { ...simple, fn: (x) => x, panel: [1, 1] }
  const pass = wire(single, initial(single), {}, p(-5, 0), p(3, 0))
  const lib = { single: verify(single, pass, {}) }
  const spec = { ...simple, panel: [2, 1], outs: ['L', 'R'], fn: (x) => x * 3 }
  const row = {
    ...empty(),
    lampGrid: 'nested',
    ports: { A: p(-5, -1) },
    nodes: [gate('single', 0, 0), gate('single', 12, 0, 'b')],
  }
  // The wire runs two rows above the chips: a wire touching a terminal joins it.
  const connected = wire(spec, row, lib, p(-4, 0), p(-4, -2), p(8, -2), p(8, 0))
  const final = wire(spec, connected, lib, p(-5, -1), p(-4, -1))
  lib.row = verify(spec, final, lib)
  assert.deepEqual(lib.row.table, [0, 3])
  const outer = layout(simple, { ...empty(), nodes: [gate('row')] }, lib)
  assert.deepEqual(
    outer.lamps.map((v) => v.pin),
    ['g.L', 'g.R'],
  )
})

test('areas contain their lamp, leave wires alone and transform with the circuit', () => {
  const d = { ...empty(), nodes: [gate('LAMP')] }
  const lamp = layout(simple, d, {}).lamps[0]
  const a = bounds([p(-1, 0), p(3, 0)])
  const strip = setLampArea(d, lamp, a)
  const view = layout(simple, strip, {})
  assert.equal(view.shape.w, 1)
  assert.equal(view.extent.w, 5)
  assert.deepEqual(view.lamps[0].area, a)
  for (const offset of [p(1, 0), p(0, -1), p(-1, 0), p(0, 1)])
    assert.throws(() => setLampArea(strip, lamp, bounds([offset])), /include the lamp/)
  const rotate = { x: 4, y: -2, r: 1, flip: true }
  const expected = bounds([p(4, -5), p(4, -1)])
  const moved = place(empty(), strip, rotate)
  assert.deepEqual(layout(simple, moved, {}).lamps[0].area, expected)
  const lib = { strip: { ...simple, design: strip, name: 'strip' } }
  const nested = { ...empty(), nodes: [{ ...gate('strip'), ...rotate }] }
  assert.deepEqual(layout(simple, nested, lib).lamps[0].area, expected)
  const copies = repeatPart(simple, strip, {}, 2, 1, 4, 0)
  assert.deepEqual(
    layout(simple, copies, {}).lamps.map((v) => v.area.left),
    [-1, 4],
  )
})

test('dense display grids verify in row order and preserve custom areas after arranging', () => {
  const s = byName.DIGIT
  const d = arrangeLamps(s, initial(s), 0, 0, 1)
  assert.deepEqual(physicalPanel(s, d).cells, s.outs)
  const v = layout(s, d, {}).lamps[0]
  const custom = setLampArea(d, v, bounds([p(0, -2), p(4, -2)]))
  const wide = arrangeLamps(s, custom, 2, 3, 8)
  const lamps = layout(s, wide, {}).lamps
  assert.equal(lamps[0].area.w, 5)
  assert.equal(lamps[1].area.w, 8)
  assert.equal(lamps[1].area.right + 1, lamps[2].area.left)
  const flipped = place(empty(), custom, { x: 0, y: 0, r: 1 })
  assert.equal(layout(s, flipped, {}).lamps[0].area.h, 5)
})
