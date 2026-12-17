import test from 'node:test'
import { Tiles } from './tiles.mjs'
import assert from 'node:assert/strict'
import { compile, verify, primitives } from './engine.mjs'
import { levels, byName, courseOrder, ready } from './levels.mjs'

import { initial, layout, repeatPart, blueprint, empty, point } from './grid.mjs'
import { programReport } from './machine.mjs'
import { contacts, keypad, pin } from './projects.mjs'
import { analyze } from './engine.mjs'
test('compose the original course, tile to 32 bits and program the resulting computer', () => {
  const library = {}
  const range = [0, 1, 2, 3],
    bus = (p) => range.map((i) => p + i)
  const A = bus('A'),
    B = bus('B'),
    D = bus('D')
  for (const s of courseOrder.filter(
    (l) =>
      l.index < 21 ||
      ['CPU', 'CONTROL', 'PANEL', 'EDITOR', 'COMPUTER'].includes(l.name) ||
      byName.EDITOR.needs.includes(l.name) ||
      l.name === 'BANK',
  )) {
    const nodes = [],
      wires = {}
    function gate(type, ...a) {
      const c = primitives[type] || library[type] || { ins: [], outs: ['Y'] }
      const id = 'n' + nodes.length
      nodes.push({ id, type })
      assert.equal(a.length, c.ins.length)
      c.ins.forEach((k, i) => (wires[id + '.' + k] = a[i]))
      return c.outs.map((x) => id + '.' + x)
    }
    const g = (...args) => gate(...args)[0]
    const not = (x) => g('NOT', x),
      and = (x, y) => g('AND', x, y),
      mux = (x, y, z) => g('MUX', x, y, z)
    const load = (i) => and('Write', and(i & 1 ? 'Addr0' : not('Addr0'), i & 2 ? 'Addr1' : not('Addr1')))
    const low = () => g('0'),
      high = () => g('1')
    const next = (p) => gate('ADD4', ...bus(p), high(), low(), low(), low()).slice(0, 4)
    let out = []
    switch (s.name) {
      case 'NOR':
        out = [not(['A', 'B'])]
        break
      case 'AND':
        out = [not([not('A'), not('B')])]
        break
      case 'OR':
        out = [['A', 'B']]
        break
      case 'XOR':
        out = [and(g('OR', 'A', 'B'), not(and('A', 'B')))]
        break
      case 'MUX':
        out = gate('OR', and('A', not('Sel')), and('B', 'Sel'))
        break
      case 'HALF':
        out = [g('XOR', 'A', 'B'), and('A', 'B')]
        break
      case 'FULL': {
        const [a, b] = gate('HALF', 'A', 'B'),
          [x, y] = gate('HALF', a, 'Cin')
        out = [x, g('OR', b, y)]
        break
      }
      case 'ADD4': {
        let c = low()
        for (const i of range) {
          const [v, k] = gate('FULL', A[i], B[i], c)
          out.push(v)
          c = k
        }
        out.push(c)
        break
      }
      case 'ALU': {
        const sum = gate('ADD4', ...A, ...B)
        out = range.map((i) =>
          mux(mux(A[i], B[i], 'Op0'), mux(sum[i], g('XOR', A[i], B[i]), 'Op0'), 'Op1'),
        )
        break
      }
      case 'BIT':
        out = gate('DELAY', mux('Q', 'D', 'Load'))
        break
      case 'REG':
        out = D.map((k) => g('BIT', k, 'Load'))
        break
      case 'COUNT':
        out = gate('REG', ...next('Q').map((k) => and(k, not('Reset'))), g('OR', 'Enable', 'Reset'))
        break
      case 'RAM': {
        const r = range.map((i) => gate('REG', ...D, load(i)))
        out = range.map((i) =>
          mux(mux(r[0][i], r[1][i], 'Addr0'), mux(r[2][i], r[3][i], 'Addr0'), 'Addr1'),
        )
        break
      }
      case 'BANK': {
        const banks = range.map((i) =>
          gate(
            'RAM',
            ...D,
            'Addr0',
            'Addr1',
            and('Write', and(i & 1 ? 'Addr2' : not('Addr2'), i & 2 ? 'Addr3' : not('Addr3'))),
          ),
        )
        out = range.map((i) =>
          mux(mux(banks[0][i], banks[1][i], 'Addr2'), mux(banks[2][i], banks[3][i], 'Addr2'), 'Addr3'),
        )
        break
      }
      case 'EDITOR': {
        const active = not('Read')
        const cursor = gate('CURSOR', ...s.ins.slice(0, 4).map((k) => and(k, active)))
        const addr = bus('PC').map((k, i) => mux(cursor[i], k, 'Read'))
        const keys = [...gate('HEX', ...s.ins.slice(4, 12)), ...gate('ASM', ...s.ins.slice(12, 23))]
        out = [
          ...gate('BANK', ...keys.slice(0, 4), ...addr, cursor[4]),
          ...gate('BANK', ...keys.slice(4), ...addr, cursor[4]),
          ...cursor.slice(0, 4),
          ...keys,
        ]
        break
      }
      case 'CURSOR': {
        const inc = g('OR', ['Next', 'Enter'], 'Back')
        const sums = gate('ADD4', ...bus('Addr'), inc, 'Back', 'Back', 'Back')
        out = [...gate('REG', ...sums.slice(0, 4).map((k) => and(k, not('Home'))), high()), 'Enter']
        break
      }
      case 'PANEL':
        out = s.ins.toReversed()
        break
      case 'COMPUTER': {
        // The CPU comes first so the EDITOR can read its PC; its inputs are
        // filled in once the data path exists.
        const cpu = gate('CPU', ...range.map(low), low(), low()),
          id = cpu[0].split('.')[0]
        const ed = gate('EDITOR', ...keypad, 'Run', ...cpu.slice(4))
        const code = ed.slice(0, 8),
          arg = code.slice(0, 4),
          q = cpu.slice(0, 4)
        const [c0, c1, imm, input, memory, store, emit, stop] = gate('CONTROL', ...code.slice(4), not(q))
        const bank = gate('BANK', ...q, ...arg, and(store, 'Run'))
        const halt = and(stop, 'Run'),
          active = and('Run', not(stop))
        range.forEach((i) => {
          const data = [and(imm, arg[i]), and(input, 'In' + i), and(memory, bank[i])]
          wires[id + '.D' + i] = [and(data, active), and(cpu[4 + i], halt)]
        })
        wires[id + '.Op0'] = and(c0, active)
        wires[id + '.Op1'] = and(c1, active)
        out = [...cpu, ...ed, and(emit, 'Run'), halt]
        break
      }
      case 'ASM':
      case 'HEX':
        out = range.map((i) => s.ins.filter((k, j) => s.fn(1 << j) & (1 << i)))
        break
      case 'CONTROL': {
        const cases = Array.from({ length: 32 }, (_, n) =>
          s.ins.map((k, i) => (n & (1 << i) ? k : not(k))).reduce(and),
        )
        out = s.outs.map((_, i) => cases.filter((_, j) => s.fn(j) & (1 << i)))
        break
      }
      case 'CPU': {
        const op = ['Op0', 'Op1'],
          advance = g('OR', ...op)
        out = [
          ...gate('REG', ...gate('ALU', ...bus('Q'), ...D, ...op), high()),
          ...gate('REG', ...next('PC').map((k, i) => mux(D[i], k, advance)), high()),
        ]
        break
      }
      case 'CHAR': {
        const letter = g('OR', 'D0', 'D1')
        out = ['D0', 'D1', low(), low(), low(), not(letter), letter, low()]
        break
      }
      case 'BAR':
        out = [g('OR', 'D0', 'D1'), 'D1', and('D0', 'D1')]
        break
      case 'DEC':
        out = range.map((i) => and(i & 1 ? 'D0' : not('D0'), i & 2 ? 'D1' : not('D1')))
        break
      case 'DIGIT':
      case 'GLYPH': {
        const codes = gate('DEC', 'D0', 'D1')
        const rows =
          s.name === 'GLYPH'
            ? [
                [0, 0, 0, 0, 0],
                [2, 5, 7, 5, 5],
                [6, 5, 6, 5, 6],
                [7, 4, 4, 4, 7],
              ]
            : [
                [7, 5, 5, 5, 7],
                [2, 6, 2, 2, 7],
                [7, 1, 7, 4, 7],
                [7, 1, 7, 1, 7],
              ]
        out = s.outs.map((_, i) => {
          const lit = codes.filter((_, j) => rows[j][Math.floor(i / 3)] & (4 >> (i % 3)))
          return lit.length ? lit : low()
        })
        break
      }
      case 'SCREEN': {
        const bytes = gate('TEXT', ...s.ins)
        out = range.flatMap((i) => gate('GLYPH', bytes[8 * i], bytes[8 * i + 1]))
        break
      }
      case 'TEXT':
        out = range.flatMap((i) => gate('CHAR', g('BIT', 'In0', load(i)), g('BIT', 'In1', load(i))))
        break
    }
    s.outs.forEach((k, i) => (wires[k] = out[i]))
    // Resolve references to a feedback register's output, as in the canvas.
    for (const k of Object.keys(wires)) if (s.outs.includes(wires[k])) wires[k] = wires[wires[k]]
    library[s.name] = verify(
      s,
      { nodes, wires, panel: s.panel ? panelFor(s, ...s.panel) : undefined },
      library,
    )
  }
  const full = library.FULL
  // The fixture has a verified truth table. Only the port geometry matters
  // when embedding it as a folded instance.
  full.design = initial(byName.FULL)
  for (const s of [byName.SLICE4, byName.ADD32]) {
    const d = stackSlices(s, s.name === 'SLICE4' ? 'FULL' : 'SLICE4', library)
    assert.deepEqual(d.tiles.toJSON(), {})
    assert.equal(d.wires['g2.Cin'], 'g1.Cout')
    library[s.name] = verify(s, d, library)
    if (s.name === 'ADD32') {
      assert.equal(library.ADD32.table, null)
      assert.equal(compile(s, d, library).run((1n << 64n) | 0xffffffffn), 1n << 32n)
    }
  }
  // A program level holds one computer; its memory is the state of the
  // Delay parts inside, typed in through the keypad pins.
  const computer = (words) => {
    const s = byName.ECHO,
      d = { nodes: [{ id: 'm', type: 'COMPUTER' }], wires: {} }
    for (const k of s.ins) d.wires['m.' + k] = k
    for (const k of s.outs) d.wires[k] = 'm.' + k
    const vm = compile(s, d, library)
    vm.run(4, true)
    for (const w of [...words, ...Array(16 - words.length).fill(160)]) vm.run(contacts(w >> 4, w & 15) | 8, true)
    vm.run(4, true)
    d.state = vm.held()
    return { d, vm }
  }
  const { vm } = computer([0x50, 0x60, 0xa0])
  // The keypad shows the assembled key, and Code the word at the cursor.
  assert.equal((vm.run(contacts(5, 0)) >> 20) & 255, 0x50)
  assert.equal((vm.run(0) >> 8) & 255, 0x50)
  vm.run(1, true)
  assert.equal((vm.run(0) >> 16) & 15, 1)
  const programs = {
    CHASE: [0x11, 0x60, 0x12, 0x60, 0x14, 0x60, 0x18, 0x60, 0x14, 0x60, 0x12, 0x60, 0x11, 0x60],
    ECHO: [0x50, 0x60],
    BLINK: [0x60, 0x3f, 0x60, 0x3f, 0x60, 0x3f, 0x60, 0x3f, 0x60, 0x3f, 0x60, 0x3f, 0x60, 0x3f, 0x60],
    FORMULA: [0x50, 0x70, 0x90, 0x90, 0x27, 0x60],
    DOWN: [0x50, 0x60, 0x45, 0x2f, 0x01],
    FIB: [0x11, 0x71, 0x80, 0x60, 0x91, 0x70, 0x81, 0x60, 0x90, 0x71, 0x39, 0x4d, 0x02],
    SQUARE: [0x50, 0x70, 0x71, 0x4b, 0x82, 0x90, 0x72, 0x81, 0x2f, 0x71, 0x03, 0x82, 0x60],
  }
  for (const [name, words] of Object.entries(programs)) {
    const report = programReport(byName[name], computer(words).d, library)
    assert.equal(report.error, '', name)
    assert.ok(report.cycles > 0)
  }
  assert.match(programReport(byName.ECHO, computer([0x50, 0x60, 0x02]).d, library).error, /halt/)
  // Out and Halt are the only signals the checker reads.
  assert.ok(pin('Halt') > pin('Out'))
  const screen = compile(byName.SCREEN, library.SCREEN.design, library)
  screen.run(16 + 12 + 1, true)
  assert.equal(screen.run(0), BigInt(library.GLYPH.table[1]) << 45n)
  assert.deepEqual(library.NOR.table, [1, 0, 0, 0])
  assert.equal(compile(levels[13], library.CPU.design, library).state, 8)
})
test('invalid designs reject missing wires, loops and hidden state', () => {
  const s = levels[0],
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
    levels[0],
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
  const vm = compile(levels[0], { nodes: nodes.reverse(), wires }, {})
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
  const vm = compile(levels[0], { nodes, wires }, { inv })
  assert.equal(vm.run(1), 0)
  assert.equal(vm.run(0), 1)
})

test('course branches, requires both paths at a merge and has no cycles', () => {
  const wins = {}
  assert.deepEqual(
    ready(wins).map((l) => l.name),
    ['OR'],
  )
  wins.OR = true
  assert.ok(ready(wins).includes(byName.TAP))
  wins.TAP = true
  assert.ok(ready(wins, 'TAP').length >= 3)
  wins.AND = true
  assert.ok(!ready(wins).includes(byName.XOR))
  wins.NOR = true
  assert.ok(ready(wins).includes(byName.XOR))
  const reached = new Set()
  for (const l of courseOrder) {
    assert.ok(l.needs.every((k) => reached.has(k)))
    assert.ok(!reached.has(l.name))
    reached.add(l.name)
  }
  assert.equal(reached.size, levels.length)
  assert.equal(ready(Object.fromEntries([...reached].map((k) => [k, true]))).length, 0)
})
import { panelFor, panelsFor } from './panels.mjs'
test('panels map individual signals and follow chip instances through nesting', () => {
  const panel = panelFor(byName.SCREEN, 12, 5)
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
    panelsFor(byName.CPU, d, lib).map((x) => x.path),
    ['b.', 'a.'],
  )
})
test('a display must drive the correct physical lamps, not just matching output pins', () => {
  const s = byName.BAR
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
    const { rows, error } = s.program ? programReport(s, initial(s), {}) : analyze(s, initial(s), {})
    assert.ok(error, s.name)
    assert.ok(
      rows.length &&
        rows.every(
          (r) =>
            r.want !== undefined && r.bits !== undefined && BigInt(r.want) < 1n << BigInt(s.outs.length),
        ),
      s.name,
    )
  }
})
test('repeat leaves gaps between copies', () => {
  const part = { nodes: [{ id: 'x', type: 'NOT', x: 0, y: 0 }], ports: {}, tiles: new Tiles() }
  const array = repeatPart(byName.OR, part, {}, 3, 4, 2, 1)
  const f = layout(byName.OR, array, {}).shape
  assert.deepEqual([f.w, f.h, array.nodes.length], [7, 7, 12])
})

test('a diode passes its input forward and keeps joined signals from flowing back', () => {
  const s = byName.TAP
  const nodes = [{ id: 'd', type: 'DIODE', x: 0, y: 0 }]
  // Y = A | B through the diode, Z = A directly.
  const m = compile(s, { nodes, wires: { 'd.A': 'A', Y: ['d.Y', 'B'], Z: 'A' } }, {})
  for (let x = 0; x < 4; x++) assert.equal(m.run(x), s.fn(x))
  // Without the diode A and B share one net, and Z sees B too.
  const joined = compile(s, { nodes: [], wires: { Y: ['A', 'B'], Z: ['A', 'B'] } }, {})
  assert.notEqual(joined.run(2), s.fn(2))
})

// Lay copies of an adder slice side by side, each carry touching the next.
function stackSlices(s, type, lib) {
  const c = lib[type],
    f = blueprint(c, lib).shape,
    p = c.design.ports
  if (p.Cin.y !== f.top || p.Cout.y !== f.bottom || p.Cin.x !== p.Cout.x)
    throw Error('Place Cin at the top and Cout directly below on the bottom edge of ' + c.name + '.')
  const d = empty(),
    width = c.name === 'FULL' ? 1 : 4,
    count = (s.outs.length - 1) / width
  function contact(name, k, i, dx, dy = 0) {
    const { x, y } = p[k]
    if (dx && x !== (dx < 0 ? f.left : f.right))
      throw Error(
        'Move ' +
          k +
          ' to the ' +
          (dx < 0 ? 'left' : 'right') +
          ' edge of ' +
          c.name +
          ' and verify it again.',
      )
    d.ports[name] = point(x + dx, y + i * f.h + dy)
  }
  for (let i = 0; i < count; i++) {
    d.nodes.push({ id: 'g' + (i + 1), type, x: f.x, y: f.y + i * f.h })
    for (let j = 0; j < width; j++)
      for (const k of ['A', 'B', 'S'])
        contact(
          k + (i * width + j),
          width === 1 ? (k === 'S' ? 'Sum' : k) : k + j,
          i,
          k === 'S' ? 1 : -1,
        )
  }
  contact('Cin', 'Cin', 0, 0, -1)
  contact('Cout', 'Cout', count - 1, 0, 1)
  d.wires = layout(s, d, lib).wires
  return d
}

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
