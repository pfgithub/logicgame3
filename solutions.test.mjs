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
  convertV4,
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

test('a workbench-v4 save becomes solutions, passing copies and a sidebar', () => {
  const lib = {}
  const won = solved()
  lib.c1 = { ...verify(s, won, {}), shape: footprint(s, won, {}), depth: 1 }
  // A custom chip saved without passing.
  const custom = initial(s, true)
  lib.c2 = { ...verify(s, solved(), {}), name: 'MINE', design: custom, shape: footprint(s, custom, {}) }
  const raw = (d) => ({ ...d, tiles: d.tiles.toJSON() })
  for (const c of Object.values(lib)) c.design = raw(c.design)
  const old = {
    level: 0,
    serial: 2,
    drafts: { 0: raw(initial(s, true)) },
    wins: { OR: 'c1', ECHO: true },
    extra: { MINE: 'c2' },
    lib,
    favorites: ['c1'],
    recent: [],
    keys: {},
    best: {},
  }
  const db = convertV4(old, levels)
  assert.deepEqual(wins(db), { OR: true })
  assert.deepEqual(
    db.solutions.OR.map((x) => x.name),
    ['Solution 1', 'Passed'],
  )
  // The level still opens the draft it had.
  assert.equal(openSolution(db, s).name, 'Solution 1')
  assert.deepEqual(db.sidebar, ['c1', 'c2'])
  assert.equal(db.lib.c2.untested, true)
  assert.equal(label(db, 'c2'), 'MINE')
  assert.equal(db.lib.c1.delay, 0)
  assert.equal(db.lib.c1.depth, undefined)
  assert.ok(passing(db, 'OR', db.solutions.OR[1]))
  assert.deepEqual(db.favorites, ['c1'])
  assert.equal(db.serial > 2, true)
  assert.ok(byName.ECHO && !copiesOf(db, 'ECHO').length)
  assert.equal(empty().nodes.length, 0)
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
  d.tiles.setAt(-1, 0, 0)
  d.tiles.setAt(1, 0, 0)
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
