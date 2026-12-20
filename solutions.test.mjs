import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, compile, verify } from './engine.mjs'
import { initial, layout, paint, lanes, point as p, empty, footprint } from './grid.mjs'
import { levels, byName } from './levels.mjs'
import {
  fresh,
  wins,
  openSolution,
  addSolution,
  recordPass,
  shelveCopy,
  shelveSolution,
  passing,
  copiesOf,
  label,
  starting,
} from './solutions.mjs'

const s = levels[0]
// The OR level's starter: A runs to Y, B is not connected.
function starter() {
  const d = initial(s, true)
  d.wires = layout(s, d, {}).wires
  return d
}
// The OR level's starter with B wired up into the bus: it passes.
function solved() {
  const d = initial(s, true)
  const e = paint(d, layout(s, d, {}), lanes([p(0, 2), p(0, -2)], 1))
  e.wires = layout(s, e, {}).wires
  return e
}

test('every pass keeps a read-only copy with its stats, and a level is solved by any', () => {
  const db = fresh()
  const x = openSolution(db, s, true)
  assert.equal(x.name, 'Solution 1')
  assert.equal(db.open.OR, x.id)
  assert.deepEqual(wins(db), {})
  x.design = solved()
  const copy = recordPass(db, s, x, analyze(s, x.design, {}))
  assert.deepEqual(wins(db), { OR: true })
  assert.equal(copy.stats.delay, 0)
  assert.equal(copy.stats.gates, 0)
  assert.equal(copy.stats.area, copy.stats.w * copy.stats.h)
  assert.ok(passing(db, 'OR', x))
  // A copy is frozen: editing the solution leaves it, and the solution no
  // longer counts as passing as it is now.
  x.design = initial(s, true)
  assert.ok(!passing(db, 'OR', x))
  assert.notDeepEqual(db.lib[copy.id].design.tiles.toJSON(), x.design.tiles.toJSON())
  // Several solutions, each with its own copies.
  const y = addSolution(db, 'OR', solved())
  assert.equal(y.name, 'Solution 2')
  recordPass(db, s, y, analyze(s, y.design, {}))
  assert.equal(copiesOf(db, 'OR').length, 2)
})

test('the sidebar holds only what you put there, untested solutions marked', () => {
  const db = fresh()
  const x = openSolution(db, s, true)
  x.design = solved()
  const copy = recordPass(db, s, x, analyze(s, x.design, {}))
  assert.deepEqual(db.sidebar, [])
  shelveCopy(db, copy.id)
  shelveCopy(db, copy.id)
  assert.deepEqual(db.sidebar, [copy.id])
  assert.equal(label(db, copy.id), 'OR · Solution 1')
  // A solution as it is now goes in as a frozen copy, marked untested, and
  // still runs as a lookup table.
  x.design = starter()
  const cid = shelveSolution(db, s, x)
  assert.equal(db.lib[cid].untested, true)
  assert.deepEqual(db.lib[cid].table, [0, 1, 0, 1])
  assert.equal(label(db, cid), 'OR · Solution 1')
  x.design = solved()
  assert.deepEqual(db.lib[cid].table, [0, 1, 0, 1])
})

test('delay counts gates only, and a folded chip adds its own', () => {
  const not = { ins: ['A'], outs: ['Y'], name: 'INV', fn: (x) => 1 - x }
  const d = { nodes: [{ id: 'n', type: 'NOT' }], wires: { 'n.A': 'A', Y: 'n.Y' } }
  const inv = verify(not, d, {})
  assert.equal(inv.delay, 1)
  const two = {
    nodes: [
      { id: 'a', type: 'inv' },
      { id: 'b', type: 'inv' },
    ],
    // A wired OR of A and the first output adds no delay.
    wires: { 'a.A': 'A', 'b.A': ['a.Y', 'A'], Y: 'b.Y' },
  }
  assert.equal(compile(not, two, { inv }).depth, 2)
  assert.equal(compile(not, two, { inv }, true, true).depth, 2)
})

test('a sandbox design names its pins and goes in the sidebar as a lookup table', () => {
  const db = fresh(),
    l = byName.SANDBOX
  const x = openSolution(db, l)
  assert.deepEqual(x.design.pins, { ins: ['A', 'B'], outs: ['Y'] })
  // An inverter with one input and a named output.
  const d = { ...starting(l), ports: { X: p(-2, 0), Inv: p(2, 0) }, pins: { ins: ['X'], outs: ['Inv'] } }
  d.nodes = [{ id: 'n', type: 'NOT', x: 0, y: 0 }]
  const spec = { ...l, ins: ['X'], outs: ['Inv'] }
  d.tiles.setAt(-1, 0, 5)
  d.tiles.setAt(1, 0, 5)
  d.wires = layout(spec, d, {}).wires
  x.design = d
  x.name = 'NEG'
  const cid = shelveSolution(db, l, x)
  assert.equal(label(db, cid), 'NEG')
  assert.equal(db.lib[cid].name, 'NEG')
  assert.deepEqual(db.lib[cid].ins, ['X'])
  assert.deepEqual(db.lib[cid].table, [1, 0])
  assert.equal(db.lib[cid].delay, 1)
  assert.equal(db.lib[cid].untested, true)
})
