import test from 'node:test'
import { Tiles } from './tiles.mjs'
import assert from 'node:assert/strict'
import {
  point as p,
  empty,
  initial,
  layout,
  relayout,
  copyDesign,
  paint,
  erase,
  lanes,
  patch,
  place,
  key,
  footprint,
  buried,
  stroke,
  expand,
} from './grid.mjs'
import { compile, verify } from './engine.mjs'
import { levels, byName } from './levels.mjs'
import { value } from './render.mjs'
function wire(s, d, ...turns) {
  const e = paint(d, layout(s, d, {}), lanes(turns, 1))
  e.wires = layout(s, e, {}).wires
  return e
}
test('ending a stroke creates a three-way OR, erasing removes it', () => {
  const s = levels[0],
    d = wire(s, initial(s, true), p(0, 2), p(0, -2))
  assert.equal(d.tiles.get('0,-2'), 7)
  assert.deepEqual(verify(s, d, {}).table, [0, 1, 1, 1])
  erase(d, ['0,-1'])
  assert.equal(layout(s, d, {}).wires.Y, 'A')
})
test('a perpendicular drag creates independent bridge channels in both orders', () => {
  const s = { ins: ['A', 'B'], outs: ['X', 'Y'] }
  const d = empty()
  d.ports = { A: p(-3, 0), B: p(0, -3), X: p(3, 0), Y: p(0, 3) }
  for (const [a, b] of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const out = { A: 'X', B: 'Y' }
    const first = wire(s, d, d.ports[a], d.ports[out[a]])
    const last = wire(s, first, d.ports[b], d.ports[out[b]])
    assert.equal(last.tiles.get('0,0'), 31)
    const vm = compile(s, last, {})
    for (let i = 0; i < 4; i++) assert.equal(vm.run(i), i)
    last.tiles.set('0,0', 15)
    last.wires = layout(s, last, {}).wires
    assert.equal(compile(s, last, {}).run(1), 3)
  }
})
test('16 lanes turn together and cross 16 other lanes independently', () => {
  const s = { ins: [], outs: [] },
    d = empty()
  const a = paint(d, layout(s, d, {}), lanes([p(0, 0), p(24, 0), p(24, 24)], 16))
  for (let i = 0; i < 16; i++) assert.equal(a.tiles.get(key(p(24 - i, 24))), 8)
  const b = paint(d, layout(s, d, {}), lanes([p(-2, 0), p(17, 0)], 16))
  const c = paint(b, layout(s, b, {}), lanes([p(0, -2), p(0, 17)], 16))
  assert.equal([...c.tiles.cells()].map((c) => c[2]).filter((x) => x === 31).length, 256)
})
test('one stroke can connect eight adjacent gates without shorting', () => {
  const names = (k) => Array.from({ length: 8 }, (_, i) => k + i)
  const s = { ins: names('A'), outs: names('B') }
  let d = initial(s)
  for (let i = 0; i < 8; i++) d.nodes.push({ id: 'n' + i, type: 'NOT', x: 0, y: i - 4 })
  for (const [a, b] of [
    [-5, 0],
    [0, 5],
  ])
    d = paint(d, layout(s, d, {}), lanes([p(a, -4), p(b, -4)], 8))
  d.wires = layout(s, d, {}).wires
  const vm = compile(s, d, {})
  for (let x = 0; x < 256; x++) assert.equal(vm.run(x), 255 - x)
})
test('wires that end at a gate connect its input and output sides only', () => {
  const s = levels[0],
    d = initial(s)
  d.nodes.push({ id: 'n', type: 'NOT', x: 0, y: 0 })
  assert.throws(() => wire(s, d, p(-5, 0), p(5, 0)), /pass through/)
  let connected = wire(s, d, p(-5, 0), p(0, 0))
  connected = wire(s, connected, p(0, 0), p(5, 0))
  assert.deepEqual(connected.wires, { 'n.A': 'B', Y: 'n.Y' })
  const vm = compile(s, connected, {})
  assert.equal(vm.run(0), 1)
  assert.equal(vm.run(2), 0)
  // A wire ending against the gate's blank side stays unconnected.
  assert.deepEqual(wire(s, connected, p(0, 0), p(0, 3)).wires, connected.wires)
  d.ports.A = p(0, 0)
  assert.throws(() => layout(s, d, {}), /occupied/)
})
test('touching parts connect output to input without a wire', () => {
  const s = levels[0],
    d = initial(s)
  Object.assign(d.ports, { B: p(-1, 0), Y: p(1, 0) })
  d.nodes.push({ id: 'n', type: 'NOT', x: 0, y: 0 })
  assert.deepEqual(layout(s, d, {}).wires, { 'n.A': 'B', Y: 'n.Y' })
  // Turned around, output faces output and input faces input: nothing joins.
  d.nodes[0].r = 2
  assert.deepEqual(layout(s, d, {}).wires, {})
  // A switch beside a level output drives it directly from any side.
  d.nodes = []
  d.ports.B = p(1, -1)
  assert.deepEqual(layout(s, d, {}).wires, { Y: 'B' })
})
test('folded components expose live signals inside nested copies', () => {
  const s = levels[1],
    d = initial(s)
  d.nodes.push({ id: 'g', type: 'NOT', x: 1, y: 0 })
  let e = wire(s, d, p(-5, -1), p(-1, -1), p(-1, 0), p(1, 0))
  e = wire(s, e, p(-5, 0), p(-1, 0))
  e = wire(s, e, p(1, 0), p(5, 0))
  const lib = { nor: verify(s, e, {}) }
  const top = {
    ...empty(),
    nodes: [{ type: 'nor', id: 'nested', x: 0, y: -1 }],
    ports: { A: p(-7, -1), B: p(-7, 0), Y: p(7, 0) },
  }
  let t = top
  for (const [a, b] of [
    [p(-7, -1), p(-5, -1)],
    [p(-7, 0), p(-5, 0)],
    [p(5, 0), p(7, 0)],
  ])
    t = paint(t, layout(s, t, lib), lanes([a, b], 1))
  const l = layout(s, t, lib)
  t.wires = l.wires
  lib.twice = verify(s, t, lib)
  const parent = {
    ...empty(),
    ports: { A: p(-9, -1), B: p(-9, 0), Y: p(9, 0) },
    nodes: [{ type: 'twice', id: 'outer', x: 0, y: -1 }],
    wires: { 'outer.A': 'A', 'outer.B': 'B', Y: 'outer.Y' },
  }
  const vm = compile(s, parent, lib)
  const world = layout(s, parent, lib)
  assert.equal(world.frames.length, 2)
  const gate = world.cells.get('1,0')
  assert.equal(gate.kind, 'gate')
  for (const i of [0, 1, 2, 3, 0]) {
    vm.run(i)
    assert.equal(value(gate, vm), !i)
    assert.equal(value(gate, vm, true), !!i)
  }
  const poked = paint(parent, world, lanes([p(1, 3), p(1, 0)], 1))
  assert.deepEqual(layout(s, poked, lib).wires, world.wires)
  assert.equal(footprint(s, t, lib).w, 15)
})
test('moving a selection rotates its edges and detaches external wires', () => {
  const s = levels[0],
    d = initial(s, true)
  const { part, rest } = patch(d, layout(s, d, {}), new Set(['-5,-2', '-4,-2', '-3,-2']))
  const moved = place(rest, part, { x: 5, y: 1, r: 1 })
  assert.deepEqual(moved.ports.A, p(7, -4))
  assert.equal(moved.tiles.get('7,-3'), 10)
  assert.equal(layout(s, moved, {}).wires.Y, undefined)
})
import { migrate, route, exposeSlice } from './routing.mjs'
test('old wired OR saves import only when their netlist survives', () => {
  const old = {
    ports: { A: p(-8, -3), B: p(0, 4), Y: p(8, -3) },
    nodes: [],
    wires: { Y: ['A', 'B'] },
    traces: [{}, {}, {}],
  }
  const save = {
    grid: true,
    level: 0,
    drafts: { 0: old },
    lib: { c1: { ...levels[0], design: old, table: [0, 1, 1, 1] } },
    wins: { OR: 'c1' },
    serial: 1,
  }
  const { db, skipped } = migrate(save, levels)
  assert.equal(skipped, 0)
  assert.deepEqual(verify(levels[0], db.drafts[0], {}).table, [0, 1, 1, 1])
  assert.equal(db.lib.c1.shape.w, 17)
  assert.equal(old.tiles, undefined)
})
test('automatic gate approach avoids occupied tiles', () => {
  const d = initial(levels[1])
  d.nodes.push({ type: 'NOT', id: 'g', x: 0, y: 0 })
  const board = layout(levels[1], d, {})
  const path = route(board, d.ports.A, p(0, 0))
  assert.equal(path.at(-2).y, 0)
  const e = paint(d, board, [path])
  assert.equal(layout(levels[1], e, {}).wires['g.A'], 'A')
})
test('erasing an approach to a crossing leaves the other lane isolated', () => {
  const s = levels[0]
  const d = wire(s, initial(s, true), p(0, 2), p(0, -4))
  erase(d, ['0,-1'])
  assert.equal(d.tiles.get('0,-2'), 5)
  assert.deepEqual(layout(s, d, {}).wires, { Y: 'A' })
})
test('a gate placed in a gap joins the wire ends and lifting it leaves the gap', () => {
  const s = levels[0],
    base = initial(s, true)
  assert.throws(
    () => layout(s, place(base, { ...empty(), nodes: [{ type: 'NOT', id: 'n', x: 0, y: 0 }] }, p(2, -2)), {}),
    /under a part/,
  )
  const gap = copyDesign(base)
  gap.tiles.delete('2,-2')
  for (const type of ['NOT', 'DELAY']) {
    const part = { ...empty(), nodes: [{ type, id: 'n', x: 0, y: 0 }] }
    const placed = place(gap, part, p(2, -2))
    const board = layout(s, placed, {})
    assert.deepEqual(board.wires, {
      ['n.' + (type === 'NOT' ? 'A' : 'D')]: 'A',
      Y: type === 'NOT' ? 'n.Y' : 'n.Q',
    })
    const { rest, part: lifted } = patch(placed, board, new Set(['2,-2']))
    assert.deepEqual(rest.tiles.toJSON(), gap.tiles.toJSON())
    assert.equal(layout(s, rest, {}).wires.Y, undefined)
    // Turned across the gap, both wire ends face blank sides.
    const rotated = place(rest, lifted, { ...p(2, -2), r: 1 })
    assert.deepEqual(layout(s, rotated, {}).wires, {})
  }
})
test('a gate in a vertical gap connects once it faces along the wire', () => {
  const s = levels[0],
    d = wire(s, initial(s, true), p(0, 2), p(0, -2))
  d.tiles.delete('0,0')
  const not = { ...empty(), nodes: [{ type: 'NOT', id: 'n', x: 0, y: 0 }] }
  assert.equal(layout(s, place(d, not, p(0, 0)), {}).wires['n.A'], undefined)
  const placed = place(d, not, { ...p(0, 0), r: 3 })
  assert.equal(layout(s, placed, {}).wires['n.A'], 'B')
})

test('touching edge pins dock after rotation and detach cleanly without tracks', () => {
  const s = { ins: ['D'], outs: ['Q'], fn: (x) => x }
  const d = wire(s, { ...empty(), ports: { D: p(-1, 0), Q: p(1, 0) } }, p(-1, 0), p(1, 0))
  const lib = { buffer: verify(s, d, {}) }
  const pair = {
    ...empty(),
    ports: { D: p(0, -2), Q: p(0, 5) },
    nodes: [
      { id: 'a', type: 'buffer', x: 0, y: 0, r: 1 },
      { id: 'b', type: 'buffer', x: 0, y: 3, r: 1 },
    ],
  }
  pair.wires = layout(s, pair, lib).wires
  assert.deepEqual(pair.wires, { 'a.D': 'D', 'b.D': 'a.Q', Q: 'b.Q' })
  assert.deepEqual(verify(s, pair, lib).table, [0, 1])
  pair.nodes[1].r = 3
  assert.equal(layout(s, pair, lib).wires['b.D'], undefined)
  pair.nodes[1].x = 1
  assert.deepEqual(layout(s, pair, lib).wires, { 'a.D': 'D' })
  assert.deepEqual(pair.tiles.toJSON(), {})
})

test('aligning old adder pins maintains connected signals', () => {
  const s = levels.find((l) => l.name === 'FULL')
  const d = wire(
    s,
    { ...empty(), ports: { A: p(-5, -1), B: p(-5, 0), Cin: p(-5, 1), Sum: p(5, 0), Cout: p(5, 1) } },
    p(-5, 0),
    p(5, 0),
  )
  const aligned = exposeSlice(s, d, {})
  assert.deepEqual(aligned.wires, d.wires)
  assert.equal(aligned.ports.Cin.x, aligned.ports.Cout.x)
  assert.equal(aligned.ports.Cin.y, layout(s, aligned, {}).shape.top)
  assert.equal(exposeSlice(s, aligned, {}), aligned)
})
test('a chip is a solid rectangle whose terminals connect only out of its edges', () => {
  // An AND whose top-right corner is empty, with Y in the corner below it.
  const and = { name: 'AND', ins: ['A', 'B'], outs: ['Y'], fn: (x) => +(x === 3) }
  const inner = {
    ...empty(),
    ports: { A: p(-5, -1), B: p(-5, 0), Y: p(-1, 0) },
    nodes: [
      { id: 'g1', type: 'NOT', x: -4, y: -1 },
      { id: 'g2', type: 'NOT', x: -4, y: 0 },
      { id: 'g3', type: 'NOT', x: -2, y: 0 },
    ],
    tiles: Tiles.of({ '-3,-1': 6, '-3,0': 13 }),
  }
  inner.wires = layout(and, inner, {}).wires
  const lib = { c5: verify(and, inner, {}) }
  const s = levels[3]
  const chip = { ...empty(), ports: {}, nodes: [{ id: 'c', type: 'c5', x: 0, y: 0 }] }
  const board = layout(s, chip, lib)
  const [box] = board.frames
  for (let y = box.top; y <= box.bottom; y++)
    for (let x = box.left; x <= box.right; x++) assert.equal(board.cells.get(x + ',' + y)?.owner, 'c')
  const y = [...board.cells.values()].find((v) => v.pin === 'c.Y')
  const notch = p(y.x, y.y - 1)
  assert.equal(board.cells.get(key(notch)).kind, 'fill')
  // Nothing can go in the empty corner.
  const not = { id: 'n', type: 'NOT', ...notch }
  assert.throws(() => layout(s, { ...chip, nodes: [...chip.nodes, not] }, lib), /occupied/)
  assert.throws(() => layout(s, { ...chip, tiles: Tiles.of({ [key(notch)]: 5 }) }, lib), /under a part/)
  // Y connects out of the right edge, and A and B out of the left edge.
  const ports = { Y: p(y.x + 1, y.y), A: p(box.left - 1, box.top), B: p(box.left - 1, box.bottom) }
  const wired = layout(s, { ...chip, ports }, lib).wires
  assert.deepEqual(wired, { 'c.A': 'A', 'c.B': 'B', Y: 'c.Y' })
  // A terminal off the edge would be buried in the chip.
  const extra = [
    { id: 'e1', type: 'NOT', x: 0, y: 0 },
    { id: 'e2', type: 'NOT', x: -1, y: 1 },
  ]
  const deep = { ...inner, nodes: [...inner.nodes, ...extra] }
  assert.deepEqual(buried(and, deep, {}), ['Y'])
  assert.deepEqual(buried(and, inner, {}), [])
})

test('a diode on the board takes input at its back and drives its front', () => {
  const s = byName.TAP
  // A at the left, a diode facing east, then Y. A also reaches Z below.
  const d = {
    ...empty(),
    ports: { A: p(-1, 0), Y: p(1, 0), B: p(1, -1), Z: p(-1, 1) },
    nodes: [{ id: 'd', type: 'DIODE', x: 0, y: 0 }],
  }
  const board = layout(s, d, {})
  assert.deepEqual(board.wires, { 'd.A': 'A', Y: ['B', 'd.Y'], Z: 'A' })
  const m = compile(s, { nodes: d.nodes, wires: board.wires }, {})
  for (let x = 0; x < 4; x++) assert.equal(m.run(x), s.fn(x))
  // Turned around, the diode faces A: nothing drives Y but B.
  const back = layout(s, { ...d, nodes: [{ ...d.nodes[0], r: 2 }] }, {})
  assert.equal(back.wires['d.A'], undefined)
})
test('changing an earlier layout gives the same board as laying out from nothing', () => {
  const s = levels[1],
    d = initial(s)
  d.nodes.push({ id: 'g', type: 'NOT', x: 1, y: 0 })
  let e = wire(s, d, p(-5, -1), p(-1, -1), p(-1, 0), p(1, 0))
  e = wire(s, e, p(-5, 0), p(-1, 0))
  e = wire(s, e, p(1, 0), p(5, 0))
  const lib = { nor: verify(s, e, {}) }
  const seen = (b) =>
    JSON.stringify([
      [...b.cells.values()].map((v) => [v.x, v.y, v.kind, v.mask, v.h, v.v].join('|')).sort(),
      Object.entries(b.wires).sort(),
      b.shape,
      b.frames.length,
    ])
  let t = { ...empty(), ports: { A: p(-7, -1), B: p(-7, 0), Y: p(7, 0) } }
  let board = layout(s, t, lib)
  const steps = [
    (t) => ({ ...t, nodes: [{ type: 'nor', id: 'n', x: 0, y: -1 }] }),
    (t) => paint(t, board, lanes([p(-7, -1), p(-5, -1)], 1)),
    (t) => paint(t, board, lanes([p(-7, 0), p(-5, 0)], 1)),
    (t) => paint(t, board, lanes([p(5, 0), p(7, 0)], 1)),
    (t) => ({ ...t, nodes: [...t.nodes, { type: 'NOT', id: 'm', x: 8, y: 0 }], ports: { ...t.ports, Y: p(9, 0) } }),
    (t) => {
      const next = { ...t, tiles: t.tiles.copy() }
      erase(next, ['-6,0'])
      return next
    },
    (t) => ({ ...t, nodes: t.nodes.filter((n) => n.id !== 'n') }),
  ]
  for (const change of steps) {
    t = change(t)
    board = relayout(board, s, t, lib)
    assert.equal(seen(board), seen(layout(s, t, lib)))
  }
})
test('a stroke from across a bundle splits it in order, and from its end turns it', () => {
  const s = { ins: [], outs: [] }
  // Four wires on rows 5 to 8 from x 9 to 24.
  let d = empty()
  for (let y = 5; y < 9; y++) d = paint(d, layout(s, d, {}), [expand([p(9, y), p(24, y)])])
  const split = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(14, 5), p(14, 2), 4))
  // Column 14 + j joins row 5 + j and bridges the rows above it.
  for (let j = 0; j < 4; j++) {
    assert.equal(split.tiles.get(14 + j + ',' + (5 + j)), 13, 'join ' + j)
    for (let i = 0; i < j; i++) assert.equal(split.tiles.get(14 + j + ',' + (5 + i)), 31, 'bridge ' + j + ' over ' + i)
  }
  const net = layout(s, split, {})
  const top = (x) => net.cells.get(x + ',2').h
  for (let j = 0; j < 4; j++) assert.deepEqual(top(14 + j), net.cells.get('9,' + (5 + j)).h)
  // From the end, the lower wires are carried on, so nothing is bridged.
  const turn = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(24, 5), p(24, 1), 4))
  for (let j = 0; j < 4; j++) assert.equal(turn.tiles.get(24 + j + ',' + (5 + j)), 12)
  assert.equal([...turn.tiles.cells()].filter(([, , m]) => m & 16).length, 0)
  // Two lanes from the middle wire take rows 6 and 7 only.
  const part = stroke(layout(s, d, {}), p(14, 6), p(14, 12), 2)
  assert.deepEqual(part.map((q) => [q[0].x, q[0].y, q.at(-1).y]), [
    [14, 6, 12],
    [15, 7, 12],
  ])
  // In empty space the lanes start side by side.
  assert.deepEqual(stroke(layout(s, d, {}), p(0, 0), p(5, 1), 3).map((q) => key(q[0]) + '>' + key(q.at(-1))), [
    '0,0>5,0',
    '0,1>5,1',
    '0,2>5,2',
  ])
})
test('a wire touching a part input or output joins it without pointing at it', () => {
  const s = { ins: ['A'], outs: ['Y'] }
  // A wire runs along the row above both ports.
  const d = { ...empty(), ports: { A: p(0, 1), Y: p(4, 1) }, tiles: Tiles.of({ '0,0': 1, '1,0': 5, '2,0': 5, '3,0': 5, '4,0': 4 }) }
  const board = layout(s, d, {})
  assert.equal(board.wires.Y, 'A')
  assert.equal(board.cells.get('0,0').reach, 2)
})
