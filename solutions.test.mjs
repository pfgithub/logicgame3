import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, compile, verify } from './engine.mjs'
import { initial, layout, paint, lanes, point as p, empty, footprint } from './grid.mjs'
import { levels, byId } from './levels.mjs'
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
  retired,
  signature,
  reviveDb,
} from './solutions.mjs'

const s = byId.or
// The OR level's starter: A runs to Y, B is not connected.
function starter() {
  const d = initial(s)
  d.wires = layout(s, d, {}).wires
  return d
}
// The OR level's starter with B wired up into the bus: it passes.
function solved() {
  const d = initial(s)
  const e = paint(d, layout(s, d, {}), lanes([p(0, 2), p(0, -2)], 1))
  e.wires = layout(s, e, {}).wires
  return e
}
// A save with OR solved, as it would be stored and read back.
function savedWin() {
  const db = fresh()
  const x = openSolution(db, s)
  x.design = solved()
  recordPass(db, s, x, analyze(s, x.design, {}))
  return { db: reviveDb(structuredClone(db)), x }
}
const courseOf = (list) => Object.fromEntries(list.map((l) => [l.id, l]))

test('every pass keeps a read-only copy with its stats, and a level is solved by any', () => {
  const db = fresh()
  const x = openSolution(db, s)
  assert.equal(x.name, 'Solution 1')
  assert.equal(db.open.or, x.id)
  assert.deepEqual(wins(db), {})
  x.design = solved()
  const copy = recordPass(db, s, x, analyze(s, x.design, {}))
  assert.deepEqual(wins(db), { or: true })
  assert.equal(copy.stats.delay, 0)
  assert.equal(copy.stats.gates, 0)
  assert.equal(copy.stats.area, copy.stats.w * copy.stats.h)
  assert.ok(passing(db, 'or', x))
  // A copy is frozen: editing the solution leaves it, and the solution no
  // longer counts as passing as it is now.
  x.design = starter()
  assert.ok(!passing(db, 'or', x))
  assert.notDeepEqual(db.lib[copy.id].design.tiles.toJSON(), x.design.tiles.toJSON())
  // Several solutions, each with its own copies.
  const y = addSolution(db, s, solved())
  assert.equal(y.name, 'Solution 2')
  recordPass(db, s, y, analyze(s, y.design, {}))
  assert.equal(copiesOf(db, 'or').length, 2)
})

test('the sidebar holds only what you put there, untested solutions marked', () => {
  const db = fresh()
  const x = openSolution(db, s)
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
    l = byId.sandbox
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

test('level ids are unique and every level they name exists', () => {
  assert.equal(new Set(levels.map((l) => l.id)).size, levels.length)
  for (const l of levels) {
    assert.match(l.id, /^[a-z0-9]+$/)
    for (const k of l.needs) assert.ok(byId[k], l.id + ' needs ' + k)
  }
})

test('the save names levels only by id, never by place in the course', () => {
  const { db } = savedWin()
  const text = JSON.stringify(db)
  assert.ok(!/"index"/.test(text))
  assert.equal(db.at, 'or')
  assert.ok(db.solutions.or)
  assert.equal(Object.values(db.copies)[0].level, 'or')
  assert.equal(db.lib[Object.keys(db.copies)[0]].source, 'or')
})

test('a win survives levels being reordered, renamed and removed', () => {
  const { db, x } = savedWin()
  const moved = { ...s, name: 'JOIN', title: 'Join two wires', at: [4, 9], x: 4, y: 9 }
  const course = courseOf([byId.xor, moved, byId.not])
  assert.deepEqual(wins(db, course), { or: true })
  assert.ok(passing(db, 'or', x, course))
  assert.deepEqual(retired(db, course), [])
  // Taken out of the course, its work stays in the save, listed as retired.
  const without = courseOf([byId.xor, byId.not])
  assert.deepEqual(wins(db, without), {})
  assert.deepEqual(retired(db, without), ['or'])
  assert.equal(db.solutions.or.length, 1)
  // Put back, it counts again.
  assert.deepEqual(wins(db, courseOf([s])), { or: true })
})

test('a level that asks for something new no longer counts old passes, but keeps the solutions', () => {
  const { db, x } = savedWin()
  const and = { ...s, fn: (v) => (v === 3 ? 1 : 0) }
  assert.notEqual(signature(and), signature(s))
  assert.deepEqual(wins(db, courseOf([and])), {})
  assert.ok(!passing(db, 'or', x, courseOf([and])))
  assert.equal(db.solutions.or[0].id, x.id)
  // A level that asks for the same with other words still counts.
  assert.equal(signature({ ...s, desc: 'Other words', hint: '' }), signature(s))
})

test('an old solution opens on pins added to and removed from its level', () => {
  const { db, x } = savedWin()
  // C is new, B is gone.
  const changed = { ...s, ins: ['A', 'C'], layout: null }
  const opened = openSolution(db, changed, {})
  assert.equal(opened.id, x.id)
  assert.deepEqual(Object.keys(opened.design.ports).sort(), ['A', 'C', 'Y'])
  assert.deepEqual(opened.pins, { ins: ['A', 'C'], outs: ['Y'] })
  // C is where the level puts it, as that tile is free.
  assert.deepEqual(opened.design.ports.C, initial(changed).ports.C)
  // The wire that went into B stays, with an open end.
  assert.deepEqual(opened.design.tiles.toJSON(), solved().tiles.toJSON())
  const board = layout(changed, opened.design, {})
  assert.equal(board.wires.Y, 'A')
  // A new pin whose own tile is taken goes on the nearest free one.
  const crowded = { ...s, ins: ['A', 'B', 'D'], layout: (d) => Object.assign(d.ports, { D: p(0, -2) }) }
  const again = openSolution(db, crowded, {})
  assert.notDeepEqual(again.design.ports.D, p(0, -2))
  assert.ok(Math.abs(again.design.ports.D.x) <= 1 && Math.abs(again.design.ports.D.y + 2) <= 1)
})

test('a level adds only the basic parts it and the levels before it introduce', async () => {
  const { partsOf } = await import('./levels.mjs')
  assert.deepEqual([...partsOf(byId.or)], [])
  assert.ok(partsOf(byId.nor).has('NOT'))
  assert.ok(!partsOf(byId.nor).has('DELAY'))
  assert.ok(partsOf(byId.cpu).has('DELAY'))
  assert.equal(partsOf(byId.sandbox), null)
})
