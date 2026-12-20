import test from 'node:test'
import { Tiles } from './tiles.mjs'
import assert from 'node:assert/strict'
import { compile, verify, primitives } from './engine.mjs'
import { levels, byId, courseOrder, ready } from './levels.mjs'
import { initial, layout, repeatPart } from './grid.mjs'
import { analyze } from './engine.mjs'
test('invalid designs reject missing wires, loops and hidden state', () => {
  const s = byId.or,
    nodes = [{ id: 'x', type: 'NOT' }]
  assert.throws(() => verify(s, { nodes, wires: {} }, {}), /Connect/)
  assert.throws(() => verify(s, { nodes, wires: { 'x.A': 'x.Y', Y: 'x.Y' } }, {}), /Feedback/)
  assert.throws(
    () => verify(s, { nodes: [{ id: 'x', type: 'DELAY' }], wires: { 'x.D': 'A', Y: 'x.Q' } }, {}),
    /storage/,
  )
})
test('clock samples every delay before committing any updates', () => {
  const vm = compile(
    byId.or,
    {
      nodes: ['a', 'b'].map((id) => ({ id, type: 'DELAY' })),
      wires: { 'a.D': 'A', 'b.D': 'a.Q', Y: 'b.Q' },
    },
    {},
  )
  assert.deepEqual([vm.run(1, true), vm.run(0, true), vm.run(0, true), vm.run(0)], [0, 0, 1, 0])
})
test('100,000 NOT gates in reverse dependency order', () => {
  const nodes = [],
    wires = {}
  let v = 'A'
  for (let i = 0; i < 100000; i++) {
    const id = 'g' + i
    nodes.push({ id, type: 'NOT' })
    wires[id + '.A'] = v
    v = id + '.Y'
  }
  wires.Y = v
  const start = performance.now()
  const vm = compile(byId.or, { nodes: nodes.reverse(), wires }, {})
  const compiled = performance.now()
  for (let i = 0; i < 100; i++) assert.equal(vm.run(i & 1), i & 1)
  const warm = performance.now()
  for (let i = 0; i < 1000; i++) assert.equal(vm.run(i & 1), i & 1)
  console.log(
    'Compile ms',
    Math.round(compiled - start),
    '1000 warm evaluations ms',
    Math.round(performance.now() - warm),
  )
})

test('mixed large networks preserve ordering across generated blocks and NOT runs', () => {
  const inv = verify(
    { ins: ['A'], outs: ['Y'], fn: (x) => 1 - x },
    { nodes: [{ id: 'g', type: 'NOT' }], wires: { 'g.A': 'A', Y: 'g.Y' } },
    {},
  )
  const nodes = [],
    wires = {}
  let signal = 'A'
  for (let i = 0; i < 5001; i++) {
    const id = 'u' + i,
      type = i % 100 === 0 ? 'inv' : 'NOT'
    nodes.push({ id, type })
    wires[id + '.A'] = signal

    signal = id + '.Y'
  }
  wires.Y = signal
  const vm = compile(byId.or, { nodes, wires }, { inv })
  assert.equal(vm.run(1), 0)
  assert.equal(vm.run(0), 1)
})

test('course branches, requires both paths at a merge and has no cycles', () => {
  const wins = {}
  assert.deepEqual(
    ready(wins).map((l) => l.id),
    ['or'],
  )
  wins.or = true
  assert.ok(ready(wins).includes(byId.oneway) && ready(wins).includes(byId.not))
  // A level that builds on two others waits for both.
  const merge = levels.find((l) => l.needs.length > 1)
  for (const k of merge.needs.slice(1)) wins[k] = true
  assert.ok(!ready(wins).includes(merge))
  const reached = new Set()
  for (const l of courseOrder) {
    assert.ok(
      l.needs.every((k) => reached.has(k)),
      l.id,
    )
    assert.ok(!reached.has(l.id))
    reached.add(l.id)
  }
  assert.equal(reached.size, levels.length)
  assert.equal(ready(Object.fromEntries([...reached].map((k) => [k, true]))).length, 0)
  // Each level's map place is its own.
  assert.equal(new Set(levels.map((l) => l.x + ',' + l.y)).size, levels.length)
})
import { panelFor, panelsFor } from './panels.mjs'
test('panels map individual signals and follow chip instances through nesting', () => {
  // Four 3 × 5 glyphs in a row, each lamp named by its glyph and place.
  const outs = [...'ABCD'].flatMap((g) => Array.from({ length: 15 }, (_, i) => g + i))
  const spec = { ins: [], outs, panel: [12, 5], groupWidth: 3 }
  const panel = panelFor(spec, 12, 5)
  assert.deepEqual(panel.cells.slice(0, 6), ['A0', 'A1', 'A2', 'B0', 'B1', 'B2'])
  assert.equal(panel.cells.at(-1), 'D14')
  assert.equal(new Set(panel.cells).size, 60)
  const lib = { chip: { name: 'SCREEN', design: { nodes: [], panel } } }
  const d = {
    nodes: [
      { id: 'a', type: 'chip' },
      { id: 'b', type: 'chip' },
    ],
  }
  assert.deepEqual(
    panelsFor(byId.cpu, d, lib).map((x) => x.path),
    ['b.', 'a.'],
  )
})
test('a display must drive the correct physical lamps, not just matching output pins', () => {
  const s = byId.bar
  const d = {
    nodes: [
      { id: 'a', type: 'NOT' },
      { id: 'b', type: 'NOT' },
      { id: 'c', type: 'NOT' },
    ],
    wires: { 'a.A': 'D0', 'b.A': 'D1', 'c.A': ['a.Y', 'b.Y'], L0: ['D0', 'D1'], L1: 'D1', L2: 'c.Y' },
  }
  assert.throws(() => verify(s, d, {}), /light panel/)
  d.panel = panelFor(s, 3, 1)
  assert.deepEqual(verify(s, d, {}).table, [0, 1, 3, 7])
  d.panel.cells.reverse()
  assert.throws(() => verify(s, d, {}), /Row 1, column 1/)
  ;[d.wires.L2, d.wires.L0] = [d.wires.L0, d.wires.L2]
  assert.deepEqual(verify(s, d, {}).table, [0, 4, 6, 7])
})

test('every challenge exposes expected samples before construction', () => {
  for (const s of levels.filter((l) => !l.sandbox)) {
    const { rows, error } = analyze(s, initial(s), {})
    assert.ok(error, s.id)
    assert.ok(rows.length, s.id)
    for (const r of rows) {
      assert.ok(r.want !== undefined && r.bits !== undefined, s.id)
      if (!s.program) assert.ok(BigInt(r.want) < 1n << BigInt(s.outs.length), s.id)
    }
  }
})
test('repeat leaves gaps between copies', () => {
  const part = { nodes: [{ id: 'x', type: 'NOT', x: 0, y: 0 }], ports: {}, tiles: new Tiles() }
  const array = repeatPart(byId.or, part, {}, 3, 4, 2, 1)
  const f = layout(byId.or, array, {}).shape
  assert.deepEqual([f.w, f.h, array.nodes.length], [7, 7, 12])
})

test('a diode passes its input forward and keeps joined signals from flowing back', () => {
  const s = byId.oneway
  const nodes = [{ id: 'd', type: 'DIODE', x: 0, y: 0 }]
  // Y = A | B through the diode, Z = A directly.
  const m = compile(s, { nodes, wires: { 'd.A': 'A', Y: ['d.Y', 'B'], Z: 'A' } }, {})
  for (let x = 0; x < 4; x++) assert.equal(m.run(x), s.fn(x))
  // Without the diode A and B share one net, and Z sees B too.
  const joined = compile(s, { nodes: [], wires: { Y: ['A', 'B'], Z: ['A', 'B'] } }, {})
  assert.notEqual(joined.run(2), s.fn(2))
})

test('a design keeps its Delay states, and its tests start from them', () => {
  // A toggle: the Delay feeds back through a NOT.
  const s = { name: 'T', ins: [], outs: ['Q'], step: (x) => 1 - x }
  const d = {
    nodes: [
      { id: 'r', type: 'DELAY' },
      { id: 'n', type: 'NOT' },
    ],
    wires: { 'n.A': 'r.Q', 'r.D': 'n.Y', Q: 'r.Q' },
  }
  assert.equal(analyze(s, d, {}).error, undefined)
  const vm = compile(s, d, {})
  vm.run(0, true)
  d.state = vm.held()
  assert.deepEqual(d.state, { r: 1 })
  assert.equal(compile(s, d, {}).run(0), 1)
  // Left on by hand, the toggle fails its test until it is reset.
  assert.match(analyze(s, d, {}).error, /expected 0, got 1/)
  vm.clear()
  d.state = vm.held()
  assert.equal(analyze(s, d, {}).error, undefined)
  // Placed as a chip, it starts from the state its design saved, and the
  // outer design saves only what differs.
  d.state = { r: 1 }
  const lib = { t: { ...s, design: d } }
  const outer = { nodes: [{ id: 'c', type: 't' }], wires: { Q: 'c.Q' } }
  const m = compile(s, outer, lib)
  assert.equal(m.run(0), 1)
  assert.deepEqual(m.held(), {})
  m.run(0, true)
  assert.deepEqual(m.held(), { 'c.r': 0 })
  outer.state = m.held()
  assert.equal(compile(s, outer, lib).run(0), 0)
})
