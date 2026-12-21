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
  brush,
  expand,
} from './grid.mjs'
import { compile, verify } from './engine.mjs'
import { byId } from './levels.mjs'
// A level's pins in their default columns, without the level's own layout.
const plain = (s) => initial({ ...s, layout: null })
import { value } from './render.mjs'
function wire(s, d, ...turns) {
  const e = paint(d, layout(s, d, {}), lanes(turns, 1))
  e.wires = layout(s, e, {}).wires
  return e
}
test('ending a stroke creates a three-way OR, erasing removes it', () => {
  const s = byId.or,
    d = wire(s, initial(s), p(0, 2), p(0, -2))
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
  for (let i = 0; i < 16; i++) assert.equal(a.tiles.get(key(p(24 - i, 24))), 10)
  const b = paint(d, layout(s, d, {}), lanes([p(-2, 0), p(17, 0)], 16))
  const c = paint(b, layout(s, b, {}), lanes([p(0, -2), p(0, 17)], 16))
  assert.equal([...c.tiles.cells()].map((c) => c[2]).filter((x) => x === 31).length, 256)
})
test('one stroke can connect eight adjacent gates without shorting', () => {
  const names = (k) => Array.from({ length: 8 }, (_, i) => k + i)
  const s = { ins: names('A'), outs: names('B') }
  let d = plain(s)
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
  const s = byId.or,
    d = plain(s)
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
  const s = byId.or,
    d = plain(s)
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
  const s = byId.nor,
    d = plain(s)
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
  const s = byId.or,
    d = initial(s)
  const { part, rest } = patch(d, layout(s, d, {}), new Set(['-5,-2', '-4,-2', '-3,-2']))
  const moved = place(rest, part, { x: 5, y: 1, r: 1 })
  assert.deepEqual(moved.ports.A, p(7, -4))
  // The moved wire keeps its arms; the one left behind ends open.
  assert.equal(moved.tiles.get('7,-3'), 10)
  assert.equal(moved.tiles.get('-2,-2'), 5)
  assert.equal(layout(s, moved, {}).wires.Y, undefined)
})
test('erasing an approach to a crossing leaves the other lane isolated', () => {
  const s = byId.or
  const d = wire(s, initial(s), p(0, 2), p(0, -4))
  erase(d, ['0,-1'])
  // The bridge keeps its arm toward the gap, an open end.
  assert.equal(d.tiles.get('0,-2'), 31)
  assert.deepEqual(layout(s, d, {}).wires, { Y: 'A' })
})
test('a gate placed in a gap joins the wire ends and lifting it leaves the gap', () => {
  const s = byId.or,
    base = initial(s)
  assert.throws(
    () => layout(s, place(base, { ...empty(), nodes: [{ type: 'NOT', id: 'n', x: 0, y: 0 }] }, p(2, -2)), {}),
    /under a part/,
  )
  const gap = copyDesign(base)
  erase(gap, ['2,-2'])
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
  const s = byId.or,
    d = wire(s, initial(s), p(0, 2), p(0, -2))
  erase(d, ['0,0'])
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
  const s = byId.xor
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
  const s = byId.oneway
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
  const s = byId.nor,
    d = plain(s)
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
  // Four wires on rows 4 to 7 from x 9 to 24, from inputs A to D.
  const s = { ins: ['A', 'B', 'C', 'D'], outs: [] }
  let d = { ...empty(), ports: { A: p(8, 4), B: p(8, 5), C: p(8, 6), D: p(8, 7) } }
  for (let y = 4; y < 8; y++) d = paint(d, layout(s, d, {}), [expand([p(9, y), p(24, y)])])
  const board = layout(s, d, {})
  // Centred on the cursor: an even width centres on the nearest tile edge,
  // and the diagonal slides to fit the four real wires.
  for (const f of [p(15.2, 5.3), p(15.4, 5.9), p(15, 4), p(15, 7.4)])
    assert.deepEqual(brush(board, f, 4).starts.map(key), ['14,4', '15,5', '16,6', '17,7'], key(f))
  assert.deepEqual(brush(board, p(16.2, 5), 4).starts.map(key), ['15,4', '16,5', '17,6', '18,7'])
  // In empty space the lanes are centred too, across the stroke R picks.
  assert.deepEqual(brush(board, p(3, 0.2), 3).starts.map(key), ['3,-1', '3,0', '3,1'])
  assert.deepEqual(brush(board, p(3.2, 0), 2, 1, true).starts.map(key), ['3,0', '4,0'])
  assert.deepEqual(brush(board, p(3, 0), 2, 2, true).starts.map(key), ['2,0', '4,0'])
  // Fewer wires than the width: take as many as are there.
  assert.equal(brush(board, p(15, 5), 6).starts.length, 4)
  // Spaced lanes take every other wire, whichever pair the cursor is nearest.
  assert.deepEqual(brush(board, p(15, 4), 2, 2).along.map(key), ['15,4', '15,6'])
  assert.deepEqual(brush(board, p(15, 5), 2, 2).along.map(key), ['15,5', '15,7'])
  assert.deepEqual(brush(board, p(15, 7), 2, 2).along.map(key), ['15,5', '15,7'])
  const split = paint(d, board, stroke(board, p(15.2, 5.3), p(15, 1), 4))
  // Column 14 + j joins row 4 + j and bridges the rows above it.
  for (let j = 0; j < 4; j++) {
    assert.equal(split.tiles.get(14 + j + ',' + (4 + j)), 13, 'join ' + j)
    for (let i = 0; i < j; i++) assert.equal(split.tiles.get(14 + j + ',' + (4 + i)), 31, 'bridge ' + j + ' over ' + i)
  }
  const net = layout(s, split, {})
  for (let j = 0; j < 4; j++) assert.deepEqual(net.cells.get(14 + j + ',1').h, ['ABCD'[j]])
  // At the end the diagonal slides back inside the wires.
  for (const f of [p(22.6, 5.5), p(23.4, 5.5), p(24.4, 5.5)])
    assert.deepEqual(brush(board, f, 4).starts.map(key), ['21,4', '22,5', '23,6', '24,7'], key(f))
  // A turn either way drops the dead ends under the brush.
  for (const dir of [-1, 1]) {
    const turn = paint(d, board, stroke(board, p(22.6, 5.5), p(22, 5.5 + dir * 7), 4))
    const net = layout(s, turn, {})
    const row = dir < 0 ? -1 : 12
    for (let j = 0; j < 4; j++) assert.deepEqual(net.cells.get(21 + j + ',' + row).h, ['ABCD'[j]], dir + ' ' + j)
    // Each wire stops at its join, so nothing is left past it.
    for (let j = 0; j < 4; j++)
      for (let x = 22 + j; x <= 24; x++) assert.equal(turn.tiles.get(x + ',' + (4 + j)) ?? 0, dir < 0 ? 10 * (x > 21 + j) : 0, dir + ' ' + x + ',' + (4 + j))
    // Up nests with no bridges; down crosses the wires below on bridges.
    assert.equal([...turn.tiles.cells()].filter(([, , m]) => m & 16).length, dir < 0 ? 0 : 6)
  }
  // A drag that stops among the wires is refused rather than half done.
  assert.throws(() => stroke(board, p(22.6, 5.5), p(23, 4), 4), /Drag past/)
  assert.throws(() => stroke(board, p(22.6, 5.5), p(23, 7), 4), /Drag past/)
  // From the start going down, the same.
  // (Its inputs on the right this time, clear of the turn.)
  const right = { ...d, ports: { A: p(25, 4), B: p(25, 5), C: p(25, 6), D: p(25, 7) } }
  const down = paint(right, layout(s, right, {}), stroke(layout(s, right, {}), p(9, 5.5), p(9, 12), 4))
  const dn = layout(s, down, {})
  for (let j = 0; j < 4; j++)
    assert.deepEqual(dn.cells.get(brush(board, p(9, 5.5), 4).starts[j].x + ',12').h, ['ABCD'[j]])
  // Wires too short to turn only offer to carry them on, either way.
  const short = paint(d, board, [9, 10, 11, 12].map((y) => expand([p(16, y), p(17, y)])))
  const sb = layout(s, short, {})
  assert.equal(brush(sb, p(16.4, 10.5), 4).turns, undefined)
  assert.deepEqual(brush(sb, p(16.4, 10.5), 4).starts.map(key), ['16,9', '16,10', '16,11', '16,12'])
  assert.deepEqual(stroke(sb, p(16.4, 10.5), p(16, 2), 4), [])
  assert.deepEqual(stroke(sb, p(16.4, 10.5), p(12, 14), 4).map((q) => key(q[0]) + '>' + key(q.at(-1))), [
    '16,9>12,9',
    '16,10>12,10',
    '16,11>12,11',
    '16,12>12,12',
  ])
  // Dragging along the bundle carries the taken wires on.
  assert.deepEqual(stroke(board, p(24, 5.3), p(30, 5), 2).map((q) => key(q[0]) + '>' + key(q.at(-1))), ['24,5>30,5', '24,6>30,6'])
  // In empty space the lanes start side by side, and run whichever way the
  // drag mostly goes, whatever way the brush was turned.
  const ends = (q) => key(q[0]) + '>' + key(q.at(-1))
  for (const turned of [false, true]) {
    assert.deepEqual(stroke(board, p(0, 1), p(5, 9), 3, 1, turned).map(ends), ['-1,1>-1,9', '0,1>0,9', '1,1>1,9'])
    assert.deepEqual(stroke(board, p(0, 1), p(9, 4), 3, 1, turned).map(ends), ['0,0>9,0', '0,1>9,1', '0,2>9,2'])
  }
})
test('a wire joins a part only where an arm goes into it', () => {
  const s = { ins: ['A'], outs: ['Y'] }
  // A wire runs along the row above both ports, its ends open.
  const past = { ...empty(), ports: { A: p(0, 1), Y: p(4, 1) }, tiles: Tiles.of({ '0,0': 5, '1,0': 5, '2,0': 5, '3,0': 5, '4,0': 5 }) }
  const board = layout(s, past, {})
  assert.deepEqual(board.wires, {})
  assert.equal(board.cells.get('0,0').open, 4)
  // Turned down into both ports at its ends, it joins them.
  const into = { ...past, tiles: Tiles.of({ '0,0': 3, '1,0': 5, '2,0': 5, '3,0': 5, '4,0': 6 }) }
  assert.equal(layout(s, into, {}).wires.Y, 'A')
  // A tile with fewer than two arms does not exist.
  assert.throws(() => layout(s, { ...past, tiles: Tiles.of({ '0,0': 2 }) }, {}), /two arms/)
  // An arm into a blank side connects nothing and is a fault.
  const not = { ...empty(), nodes: [{ id: 'n', type: 'NOT', x: 0, y: 0 }], tiles: Tiles.of({ '0,-1': 10 }) }
  const faulty = layout({ ins: [], outs: [] }, not, {})
  assert.equal(faulty.cells.get('0,-1').fault, 2)
  assert.deepEqual(faulty.wires, {})
})
test('a lane that meets an open end from the side bends there with no stub', () => {
  // From the recording full.relay-recording.json: a wire from Y ends open
  // just left of its row, with a NOT's blank side above that spot. A stroke
  // from A up to it should bend into the wire, not poke a red arm into the NOT.
  const s = { ins: ['A'], outs: ['Y'] }
  const d = {
    ...empty(),
    ports: { A: p(0, 1), Y: p(3, -1) },
    nodes: [{ id: 'n', type: 'NOT', x: 0, y: -2, r: 0 }],
    tiles: Tiles.of({ '1,-1': 5, '2,-1': 5 }),
  }
  const board = layout(s, d, {})
  assert.equal(board.cells.get('1,-1').open, 4)
  const e = paint(d, board, stroke(board, p(0, 1), p(0, -1), 1, 1, true))
  const after = layout(s, e, {})
  assert.equal(e.tiles.get('0,-1'), 3)
  assert.equal(after.cells.get('0,-1').fault, undefined)
  assert.equal(after.wires.Y, 'A')
  // Ending in empty space with nothing else to join, it still reaches on.
  const loose = paint(d, board, stroke(board, p(0, 1), p(-1, 1), 1, 1))
  assert.equal(loose.tiles.get('-1,1'), 5)
})
test('around a turned corner the brush offers the corner diagonal, to carry the wires on', () => {
  const s = { ins: ['A', 'B', 'C', 'D'], outs: [] }
  let d = { ...empty(), ports: { A: p(12, 9), B: p(12, 10), C: p(12, 11), D: p(12, 12) } }
  // Four wires from 13 to 25 on rows 9 to 12, turned up near their end.
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(13, 10.6), p(25, 10), 4))
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(23.6, 10.6), p(23, 5), 4))
  const board = layout(s, d, {})
  for (const f of [p(23.9, 10.9), p(24.1, 10.9), p(24.1, 11.1), p(23.9, 11.1), p(25, 12), p(22.2, 9.1)])
    assert.deepEqual(brush(board, f, 4).starts.map(key), ['22,9', '23,10', '24,11', '25,12'], key(f))
  // Dragging right carries all four on, in order, crossing the turn on bridges.
  const right = layout(s, paint(d, board, stroke(board, p(23.9, 10.9), p(30, 11), 4)), {})
  for (let j = 0; j < 4; j++) assert.deepEqual(right.cells.get('30,' + (9 + j)).h, ['ABCD'[j]])
  for (let j = 0; j < 4; j++) assert.deepEqual(right.cells.get(22 + j + ',5').h, ['ABCD'[j]])
})
test('a stroke ending on wires across it joins them as one started there would', () => {
  const s = { ins: ['A', 'B', 'C', 'D'], outs: [] }
  let d = { ...empty(), ports: { A: p(17, 24), B: p(18, 24), C: p(19, 24), D: p(20, 24) } }
  // Four wires from row 16 to 23 in columns 17 to 20.
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(18.6, 16), p(18, 23), 4, 1, true))
  const board = layout(s, d, {})
  const shape = (paths) => paths.map((q) => key(q[0]) + '>' + key(q.at(-1))).join(' ')
  const lines = (paths) => paint(d, board, paths)
  // Into the side of them: the same diagonal as from there outward.
  const into = stroke(board, p(25, 19.6), p(20.2, 19.6), 4)
  assert.equal(shape(into), shape(stroke(board, p(20.2, 19.6), p(25, 19.6), 4)))
  assert.equal(shape(into), '17,18>25,18 18,19>25,19 19,20>25,20 20,21>25,21')
  // Into their end: a turn, the wires joined in order.
  const net = layout(s, lines(stroke(board, p(25, 17.6), p(20.2, 17.6), 4)), {})
  for (let j = 0; j < 4; j++) assert.deepEqual(net.cells.get('25,' + (16 + j)).h, ['ABCD'[j]])
  assert.equal([...lines(stroke(board, p(25, 17.6), p(20.2, 17.6), 4)).tiles.cells()].filter(([, , m]) => m & 16).length, 0)
})
// Nets read from tile masks alone, independent of layout: a bridge has two
// channels, any other wire tile one.
function tileNets(tiles) {
  const parent = new Map()
  const find = (a) => {
    while (parent.get(a) !== a) a = parent.get(a)
    return a
  }
  const node = (x, y, i, m) => x + ',' + y + (m & 16 ? (i % 2 ? 'v' : 'h') : '')
  const D = [p(1, 0), p(0, 1), p(-1, 0), p(0, -1)]
  for (const [x, y, m] of tiles.cells())
    for (let i = 0; i < 4; i++) if (m & (1 << i)) parent.set(node(x, y, i, m), node(x, y, i, m))
  for (const [x, y, m] of tiles.cells())
    for (let i = 0; i < 4; i++) {
      const q = tiles.get(x + D[i].x + ',' + (y + D[i].y))
      if (!(m & (1 << i)) || !(q & (1 << ((i + 2) % 4)))) continue
      const a = find(node(x, y, i, m)),
        b = find(node(x + D[i].x, y + D[i].y, (i + 2) % 4, q))
      if (a !== b) parent.set(a, b)
    }
  return (x, y, i) => {
    const m = tiles.get(x + ',' + y)
    return m & (1 << i) ? find(node(x, y, i, m)) : null
  }
}
test('random strokes join other wires only at their lanes’ ends, and never join two lanes', () => {
  const s = { ins: [], outs: [] }
  let seed = 7
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const ri = (a, b) => a + Math.floor(rand() * (b - a + 1))
  const dir = (a, b) => (b.x > a.x ? 0 : b.y > a.y ? 1 : b.x < a.x ? 2 : 3)
  let accepted = 0
  for (let run = 0; run < 100; run++) {
    let d = empty()
    const calls = []
    for (let step = 0; step < 14; step++) {
      const board = layout(s, d, {})
      const at = () => p(ri(0, 20) + [0, 0.3, 0.5, 0.7][ri(0, 3)], ri(0, 20) + [0, 0.3, 0.5, 0.7][ri(0, 3)])
      const f = at(),
        jog = () => (rand() < 0.2 ? ri(-2, 2) : 0)
      const to = rand() < 0.5 ? p(f.x + ri(-12, 12), f.y + jog()) : p(f.x + jog(), f.y + ri(-12, 12))
      let paths
      const args = [f, to, ri(1, 5), rand() < 0.8 ? 1 : 2, rand() < 0.5]
      try {
        paths = stroke(board, ...args)
        calls.push(JSON.stringify(args))
      } catch {
        continue
      }
      if (!paths.length || paths[0].length < 2) continue
      const next = paint(d, board, paths),
        before = tileNets(d.tiles),
        after = tileNets(next.tiles)
      // The old nets each lane may join: at its ends, and along wires in its way.
      // A tile's old net, by the channel a lane meets if it is a bridge.
      const old = (t, i) => {
        const m = d.tiles.get(t.x + ',' + t.y)
        return m ? before(t.x, t.y, m & 16 ? i : [0, 1, 2, 3].find((k) => m & (1 << k))) : null
      }
      const joins = paths.map((q) => {
        const i = dir(q[0], q[1]),
          along = i % 2 ? 10 : 5,
          found = new Set([old(q[0], i), old(q.at(-1), i)])
        for (const t of q) {
          const m = d.tiles.get(t.x + ',' + t.y)
          if (m && !(m & 16) && !(m & 15 & ~along)) found.add(before(t.x, t.y, [0, 1, 2, 3].find((k) => m & (1 << k))))
        }
        // A new end also joins an open end pointing at it, and whatever
        // wire it goes on into.
        for (const [t, out] of [
          [q[0], dir(q[1], q[0])],
          [q.at(-1), dir(q.at(-2), q.at(-1))],
        ]) {
          if (d.tiles.has(t.x + ',' + t.y)) continue
          for (let k = 0; k < 4; k++) {
            const n = p(t.x + [1, 0, -1, 0][k], t.y + [0, 1, 0, -1][k]),
              m = d.tiles.get(n.x + ',' + n.y),
              o = (k + 2) % 4
            if (m === undefined) continue
            if (m & (1 << o)) found.add(before(n.x, n.y, o))
            else if (k === out) found.add(before(n.x, n.y, [0, 1, 2, 3].find((i) => m & (1 << i))))
          }
        }
        found.delete(null)
        return found
      })
      const lane = paths.map((q) => after(q[0].x, q[0].y, dir(q[0], q[1])))
      const merged = new Map()
      for (const [x, y, m] of d.tiles.cells())
        for (let i = 0; i < 4; i++) {
          if (!(m & (1 << i)) || !(next.tiles.get(x + ',' + y) & (1 << i))) continue
          const now = after(x, y, i)
          if (!merged.has(now)) merged.set(now, new Set())
          merged.get(now).add(before(x, y, i))
        }
      for (const [now, olds] of merged) {
        if (olds.size < 2) continue
        const allowed = new Set(paths.flatMap((q, j) => (lane[j] === now ? [...joins[j]] : [])))
        for (const o of olds) assert.ok(allowed.has(o), 'joins ' + o + '\n' + calls.join('\n'))
      }
      for (let i = 0; i < paths.length; i++)
        for (let j = i + 1; j < paths.length; j++)
          if (lane[i] === lane[j]) assert.ok([...joins[i]].some((o) => joins[j].has(o)), 'lanes ' + i + ',' + j + ' join\n' + calls.join('\n'))
      accepted++
      d = next
    }
  }
  assert.ok(accepted > 600, 'most strokes are drawn: ' + accepted)
})
test('a stroke across the end of a bundle crosses each end on a bridge', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  // Four wires from 22 to 31 on rows 33 to 36.
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(22, 34.5), p(31, 34.5), 4))
  const board = layout(s, d, {})
  const crossed = paint(d, board, stroke(board, p(23.5, 38), p(23.5, 31), 4, 1, true))
  for (let x = 22; x <= 25; x++) for (let y = 33; y <= 36; y++) assert.equal(crossed.tiles.get(x + ',' + y), 31)
  layout(s, crossed, {})
  // A lane passing just in front of the open ends would join all four.
  assert.throws(() => stroke(board, p(20.5, 38), p(20.5, 31), 1, 1, true), /join/)
})
test('beside an earlier split the brush offers a fresh diagonal, never one on a bridge', () => {
  // From the recording alu.relay-recording.json: two wires, split upward,
  // then hovered just to the right of the split.
  const s = { ins: [], outs: [] }
  let d = empty()
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(22.06, 42.68), p(32.29, 41.89), 2))
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(26.59, 42.63), p(26.44, 38.91), 2))
  const board = layout(s, d, {})
  assert.deepEqual(brush(board, p(27.56, 42.42), 2).starts.map(key), ['28,42', '29,43'])
  // Each wire now leaves both up and down, and the two stay apart.
  const nets = tileNets(paint(d, board, stroke(board, p(27.56, 42.42), p(27.38, 47.71), 2)).tiles)
  assert.equal(nets(26, 39, 1), nets(28, 47, 1))
  assert.equal(nets(27, 39, 1), nets(29, 47, 1))
  assert.notEqual(nets(26, 39, 1), nets(27, 39, 1))
})
test('a stroke from one bundle to another joins both, turning each end', () => {
  // From the recording alu.relay-recording1.json: two pairs of wires down
  // columns 39–40 and 45–46, then a stroke from the end of one to the other.
  const s = { ins: [], outs: [] }
  let d = empty()
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(39.93, -0.63), p(39.99, 5.69), 2))
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(45.64, -0.88), p(45.43, 6.33), 2, 1, true))
  const board = layout(s, d, {})
  const next = paint(d, board, stroke(board, p(39.57, 5.52), p(45.55, 5.5), 2, 1, true)).tiles
  // Each wire on the left turns right into the matching wire on the right.
  const E = 1, S = 2, W = 4, N = 8
  assert.equal(next.get('39,5'), N | E)
  assert.equal(next.get('40,6'), N | E)
  assert.equal(next.get('45,5'), N | W)
  assert.equal(next.get('46,6'), N | W)
  // The dead ends past each turn are gone.
  assert.equal(next.get('39,6'), undefined)
  assert.equal(next.get('45,6'), E | W)
  const nets = tileNets(next)
  assert.equal(nets(39, 0, 1), nets(45, 0, 1))
  assert.equal(nets(40, 0, 1), nets(46, 0, 1))
  assert.notEqual(nets(39, 0, 1), nets(40, 0, 1))
})
test('a spaced stroke draws as many wires as asked whenever the wires are there', () => {
  // From the recording alu.relay-recording2.json: sixteen wires, then a
  // stroke sixteen wide, two apart, taken off them downward.
  const s = { ins: [], outs: [] }
  let d = empty()
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(38.24, 7.12), p(71.19, 7.36), 16))
  const board = layout(s, d, {})
  const paths = stroke(board, p(51.4, 6.59), p(49.69, 20.19), 16, 2)
  assert.equal(paths.length, 16)
  // Each new wire leaves the next old wire, two columns along from the last.
  paths.forEach((q, j) => assert.equal(key(q[0]), 38 + 2 * j + ',' + j))
  const nets = tileNets(paint(d, board, paths).tiles)
  for (let j = 0; j < 16; j++) assert.equal(nets(70, j, 2), nets(38 + 2 * j, 20, 3))
  assert.equal(new Set(Array.from({ length: 16 }, (_, j) => nets(70, j, 2))).size, 16)
  // Where enough wires are two apart, it still takes every second one.
  assert.deepEqual(brush(board, p(51.4, 6.59), 4, 2).starts.map((q) => q.y), [4, 6, 8, 10])
})
test('a drag at exactly 45° keeps the brush the way it is shown', () => {
  const s = { ins: [], outs: [] }
  const board = layout(s, empty(), {})
  assert.equal(stroke(board, p(3, 3), p(7, 7), 2, 1, true)[0][1].x, 3)
  assert.equal(stroke(board, p(3, 3), p(7, 7), 2, 1, false)[0][1].y, 3)
})
test('a turn can end head-on on the ends of wires facing it', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  const draw = (...a) => (d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), ...a)))
  draw(p(1, 6), p(1, 0), 3)
  draw(p(1.4, 5.6), p(10, 5.6), 3)
  draw(p(7, -6), p(7, -1), 3)
  draw(p(7, 5), p(7, -1), 3)
  const nets = tileNets(d.tiles)
  for (let j = 0; j < 3; j++) assert.equal(nets(j, 0, 1), nets(6 + j, -6, 1))
  assert.equal(new Set([0, 1, 2].map((j) => nets(j, 0, 1))).size, 3)
})
test('carrying wires on into the side of a bundle merges them over its diagonal', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  const draw = (...a) => (d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), ...a)))
  draw(p(1, 6), p(1, 0), 3)
  draw(p(0, -9), p(3, -9), 3)
  draw(p(1, 0.3), p(1, -10), 3)
  const nets = tileNets(d.tiles)
  for (let j = 0; j < 3; j++) assert.equal(nets(j, 6, 3), nets(3, -10 + j, 2))
  assert.equal(new Set([0, 1, 2].map((j) => nets(j, 6, 3))).size, 3)
})
test('a click puts down the brush: one straight tile per lane, turned with R', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  let board = layout(s, d, {})
  // A 1×5 brush, stacked, from a click: five horizontal tiles, kept apart.
  const paths = stroke(board, p(3.2, 4.1), p(3.2, 4.1), 5, 1, false)
  assert.deepEqual(paths.map((q) => q.map(key)), [['3,2'], ['3,3'], ['3,4'], ['3,5'], ['3,6']])
  d = paint(d, board, paths)
  for (let y = 2; y <= 6; y++) assert.equal(d.tiles.get('3,' + y), 5)
  board = layout(s, d, {})
  for (let y = 2; y <= 6; y++) assert.equal(board.cells.get('3,' + y).open, 5)
  // Turned, a single tile runs vertically.
  assert.equal(paint(empty(), layout(s, empty(), {}), stroke(layout(s, empty(), {}), p(0, 0), p(0, 0), 1, 1, true)).tiles.get('0,0'), 10)
  // Clicking where a wire already is draws nothing there.
  assert.throws(() => stroke(board, p(3, 6.6), p(3, 6.6), 2, 1, false), (e) => e.cells.map(key).join() === '3,6')
})
test('a brush wider than the wires refuses, showing where the missing ones would go', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(0, 1.5), p(8, 1.5), 2))
  const board = layout(s, d, {})
  assert.deepEqual(brush(board, p(4, 1.5), 4).missing.map(key), ['6,3', '7,4'])
  let e
  try {
    stroke(board, p(4, 1.5), p(4, 9), 4)
  } catch (x) {
    e = x
  }
  assert.match(e.message, /Only 2 wires/)
  assert.deepEqual(e.cells.map(key), ['6,3', '7,4'])
  assert.equal(e.paths.length, 2)
})
test('every refused stroke carries its lanes and the tiles at fault', () => {
  const s = { ins: [], outs: [] }
  let d = empty()
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(0, 1.5), p(8, 1.5), 4))
  const board = layout(s, d, {})
  for (const to of [p(4, 2.5), p(4, 1)]) {
    let e
    try {
      stroke(board, p(4, 1.5), to, 4)
    } catch (x) {
      e = x
    }
    assert.ok(e.paths?.length && e.cells?.length, String(e?.message))
  }
})
test('erasing every tile of a crossing leaves no tile behind', () => {
  const s = byId.or,
    d = wire(s, initial(s), p(0, 2), p(0, -4))
  erase(d, [...d.tiles.keys()])
  assert.equal(d.tiles.size, 0)
})
test('a lane taken off a wire may carry on past the end of a wire it meets head-on', () => {
  const s = { ins: [], outs: [] }
  let d = wire(s, empty(), p(0, 0), p(5, 0))
  d = wire(s, d, p(10, -3), p(10, 3))
  const board = layout(s, d, {})
  const paths = stroke(board, p(10, 0), p(2, 0), 1)
  assert.deepEqual(paths[0].at(-1), p(5, 0))
  const e = paint(d, board, paths)
  assert.equal(e.tiles.get('5,0'), 5)
  assert.equal(e.tiles.get('10,0'), 14)
  assert.equal(e.tiles.get('2,0'), 5)
})
test('lifting a wire tile beside a bridge leaves no tile where it was', () => {
  const s = byId.or,
    d = wire(s, initial(s), p(0, 2), p(0, -5))
  const { rest } = patch(d, layout(s, d, {}), new Set(['0,-3']))
  assert.equal(rest.tiles.get('0,-3'), undefined)
  assert.equal(rest.tiles.get('0,-2'), 31)
})

test('a lane started beside a pin turns into it, and its far end goes straight on', () => {
  // From recordings on HALF and FULL: started beside A and drawn up to
  // beside B, the lane joins A, which it showed joining as it started, and
  // not B.
  const s = byId.half
  const d = { ...empty(), ports: { A: p(-5, -1), B: p(-3, -3), Sum: p(5, -1), Cout: p(5, 0) } }
  const e = paint(d, layout(s, d, {}), lanes([p(-4, -1), p(-4, -3)], 1))
  assert.deepEqual(e.tiles.toJSON(), { '-4,-3': 10, '-4,-2': 10, '-4,-1': 12 })
  // Drawn the other way, from beside B, it joins B and not A.
  const down = paint(d, layout(s, d, {}), lanes([p(-4, -3), p(-4, -1)], 1))
  assert.deepEqual(down.tiles.toJSON(), { '-4,-3': 3, '-4,-2': 10, '-4,-1': 10 })
  // An end with a pin straight ahead goes into it, and a start with nothing
  // beside it goes straight on.
  const f = paint(d, layout(s, d, {}), lanes([p(1, -1), p(4, -1)], 1))
  assert.deepEqual(f.tiles.toJSON(), { '1,-1': 5, '2,-1': 5, '3,-1': 5, '4,-1': 5 })
  const g = paint(d, layout(s, d, {}), lanes([p(0, 2), p(0, 4)], 1))
  assert.deepEqual(g.tiles.toJSON(), { '0,2': 10, '0,3': 10, '0,4': 10 })
})
