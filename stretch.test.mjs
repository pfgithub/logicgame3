import test from 'node:test'
import { Tiles } from './tiles.mjs'
import assert from 'node:assert/strict'
import { point as p, empty, initial, layout, paint, lanes, stroke, erase } from './grid.mjs'
import { stretcher, isAttached } from './stretch.mjs'
import { verify } from './engine.mjs'
import { byId } from './levels.mjs'

const s = byId.or
// The OR pins in their default columns, with no wires.
function bare() {
  const d = empty()
  Object.assign(d.ports, { A: p(-5, -1), B: p(-5, 0), Y: p(5, 0) })
  return d
}
function wire(d, ...turns) {
  const e = paint(d, layout(s, d, {}), lanes(turns, 1))
  e.wires = layout(s, e, {}).wires
  return e
}
// Starter board: A (-5,-2) to Y (5,-2), B at (0,2) wired up into the bus.
const joined = () => wire(initial(s), p(0, 2), p(0, -2))
const [E, S, W, N] = [0, 1, 2, 3]

test('moving along a wire shortens it in front and extends it behind', () => {
  const d = joined()
  const to = stretcher(s, d, {}, 'B')
  const up = to(N, 1)
  assert.equal(up.reached, 1)
  assert.deepEqual(up.d.ports.B, p(0, 1))
  assert.equal(up.d.tiles.get('0,2'), undefined)
  const down = to(S, 3)
  assert.equal(down.reached, 3)
  assert.deepEqual(down.d.ports.B, p(0, 5))
  assert.equal(down.d.tiles.get('0,3'), 10)
  assert.deepEqual(verify(s, down.d, {}).table, [0, 1, 1, 1])
})
test('moving up stops beside the junction', () => {
  const to = stretcher(s, joined(), {}, 'B')
  const r = to(N, 10)
  assert.equal(r.reached, 3)
  assert.ok(r.error)
})
test('a sideways wire that ends at a junction blocks the move', () => {
  const r = stretcher(s, joined(), {}, 'B')(E, 1)
  assert.equal(r.reached, 0)
  assert.match(r.error, /junction/)
})
test('a sideways wire slides to its bend and the bend arm adjusts', () => {
  // B at (0,2) wired up to (0,0), then right to (3,0) and up into the bus at (3,-2).
  let d = initial(s)
  d = wire(d, p(0, 2), p(0, 0), p(3, 0), p(3, -2))
  assert.ok(isAttached(layout(s, d, {}), d, 'B'))
  const to = stretcher(s, d, {}, 'B')
  const right = to(E, 2)
  assert.equal(right.reached, 2)
  assert.deepEqual(right.d.ports.B, p(2, 2))
  assert.equal(right.d.tiles.get('2,0'), 3)
  assert.equal(right.d.tiles.get('0,0'), undefined)
  assert.deepEqual(verify(s, right.d, {}).table, [0, 1, 1, 1])
  // The arm only has room for two tiles before the next bend.
  assert.equal(to(E, 5).reached, 2)
  const left = to(W, 3)
  assert.equal(left.reached, 3)
  assert.equal(left.d.tiles.get('-3,0'), 3)
  assert.equal(left.d.tiles.get('-1,0'), 5)
})
test('an unwired part reports no attachment', () => {
  const d = initial(s)
  assert.equal(isAttached(layout(s, d, {}), d, 'B'), false)
})
test('a gate in a gap slides along its wire and keeps both sides connected', () => {
  const d = initial(s)
  erase(d, ['-2,-2'])
  d.nodes.push({ id: 'g1', type: 'NOT', x: -2, y: -2, r: 0 })
  d.wires = layout(s, d, {}).wires
  const to = stretcher(s, d, {}, 'g1')
  const r = to(E, 10)
  assert.equal(r.reached, 6)
  assert.equal(r.d.nodes[0].x, 4)
  assert.equal(r.d.tiles.get('-2,-2'), 5)
  assert.equal(r.d.wires.Y, 'g1.Y')
  // Vertically, the sideways runs reach the terminals before any bend.
  assert.equal(to(N, 1).reached, 0)
})
test('a touching connection grows a wire when the part moves away and shrinks back', () => {
  // B touches the NOT's input; a wire runs from the NOT's output to Y.
  const d = bare()
  Object.assign(d.ports, { B: p(-1, 0), Y: p(3, 0) })
  d.nodes.push({ id: 'n', type: 'NOT', x: 0, y: 0 })
  d.tiles = Tiles.of({ '1,0': 5, '2,0': 5 })
  d.wires = layout(s, d, {}).wires
  assert.equal(d.wires['n.A'], 'B')
  const right = stretcher(s, d, {}, 'n')(E, 2)
  assert.equal(right.reached, 2)
  assert.equal(right.d.tiles.get('0,0'), 5)
  assert.equal(right.d.tiles.get('1,0'), 5)
  assert.equal(right.d.wires['n.A'], 'B')
  // Back to touching, then away again: the contact never blocks the move.
  const back = stretcher(s, right.d, {}, 'n')(W, 2)
  assert.equal(back.reached, 2)
  assert.equal(back.d.tiles.get('0,0'), undefined)
  assert.equal(stretcher(s, back.d, {}, 'n')(E, 1).reached, 1)
})
test('a touching connection beside the move becomes a bend', () => {
  const d = bare()
  Object.assign(d.ports, { B: p(-1, 0) })
  d.nodes.push({ id: 'l', type: 'LAMP', x: 0, y: 0 })
  d.wires = layout(s, d, {}).wires
  assert.equal(d.wires['l.in'], 'B')
  const up = stretcher(s, d, {}, 'l')(N, 2)
  assert.equal(up.reached, 2)
  assert.equal(up.d.tiles.get('0,0'), 12)
  assert.equal(up.d.tiles.get('0,-1'), 10)
  assert.equal(up.d.wires['l.in'], 'B')
})
test('a drag passes a spot that would make a new connection and stops only at a block', () => {
  // B has a wire behind it and slides along the row above Y.
  const d = bare()
  Object.assign(d.ports, { A: p(-4, 0), B: p(0, 0), Y: p(2, 1) })
  d.tiles = Tiles.of({ '-3,0': 5, '-2,0': 5, '-1,0': 5 })
  d.wires = layout(s, d, {}).wires
  const to = stretcher(s, d, {}, 'B')
  assert.equal(to(E, 1).changed, false)
  const over = to(E, 2)
  assert.equal(over.reached, 2)
  assert.equal(over.changed, true)
  assert.deepEqual(over.changes.sort(), ['A', 'B', 'Y'])
  // Further on, the wire left behind B passes over Y with no arm into it,
  // so Y is not joined.
  const past = to(E, 3)
  assert.equal(past.changed, false)
  assert.equal(past.d.tiles.get('2,0'), 5)
  assert.equal(past.d.wires.Y, undefined)
})

test('a selection of ports and wire tiles stretches the wires leading to it', () => {
  // From a reported half adder: Sum, Cout and the two wire tiles above them
  // move right together, and the wire into Cout grows.
  const s = byId.half
  const d = {
    ...empty(),
    ports: { A: p(-3, 0), B: p(-3, 2), Sum: p(0, -1), Cout: p(0, 0) },
    tiles: Tiles.of({ '-2,0': 5, '-1,0': 5, '0,-3': 10, '0,-2': 10 }),
  }
  d.wires = layout(s, d, {}).wires
  const to = stretcher(s, d, {}, ['0,-1', '0,0', '0,-3', '0,-2'])
  const r = to(0, 2)
  assert.equal(r.reached, 2)
  assert.equal(r.changed, false)
  assert.deepEqual(r.d.ports.Sum, p(2, -1))
  assert.deepEqual(r.d.ports.Cout, p(2, 0))
  assert.deepEqual(r.d.tiles.toJSON(), { '-2,0': 5, '-1,0': 5, '0,0': 5, '1,0': 5, '2,-3': 10, '2,-2': 10 })
  assert.deepEqual(new Set(r.keys), new Set(['2,-1', '2,0', '2,-3', '2,-2']))
})
test('wires touching a part stretch with it', () => {
  // From the recording mux.relay-recording.json: inputs touching their
  // wires' ends moved away together, and the wires had to grow.
  let d = initial(s)
  d = paint(d, layout(s, d, {}), stroke(layout(s, d, {}), p(0, 1), p(0, -2), 1, 1, true))
  d.wires = layout(s, d, {}).wires
  assert.equal(d.tiles.get('0,1'), (1 << N) | (1 << S))
  assert.ok(isAttached(layout(s, d, {}), d, 'B'))
  const to = stretcher(s, d, {}, 'B')
  const down = to(S, 2)
  assert.equal(down.reached, 2)
  assert.ok(!down.changed)
  assert.equal(down.d.tiles.get('0,1'), (1 << N) | (1 << S))
  assert.equal(down.d.tiles.get('0,3'), (1 << N) | (1 << S))
  const up = to(N, 1)
  assert.equal(up.reached, 1)
  assert.ok(!up.changed)
  // Moving into it, the wire's new end keeps its arm into B.
  assert.equal(up.d.tiles.get('0,1'), undefined)
  assert.equal(up.d.tiles.get('0,0'), (1 << N) | (1 << S))
})
test('dragging a selected wire end along its wire shortens it', () => {
  const d = wire(initial(s), p(0, -6), p(0, -2))
  const r = stretcher(s, d, {}, ['0,-6'])(S, 2)
  assert.equal(r.reached, 2)
  assert.equal(r.d.tiles.get('0,-6'), undefined)
  assert.equal(r.d.tiles.get('0,-4'), 10)
  assert.equal(r.d.tiles.get('0,-3'), 10)
})
