import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, verify, primitives } from './engine.mjs'
import { levels } from './levels.mjs'

test('solve the complete course by composing prior solutions', () => {
  const library = {}
  const range = [0, 1, 2, 3],
    bus = (p) => range.map((i) => p + i)
  const A = bus('A'),
    B = bus('B'),
    D = bus('D')
  for (const s of levels) {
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
      case 'NOT':
        out = gate('NAND', 'A', 'A')
        break
      case 'AND':
        out = [not(g('NAND', 'A', 'B'))]
        break
      case 'OR':
        out = gate('NAND', not('A'), not('B'))
        break
      case 'XOR':
        out = [and(g('OR', 'A', 'B'), g('NAND', 'A', 'B'))]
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
      case 'TEXT':
        out = range.flatMap((i) => gate('CHAR', g('BIT', 'In0', load(i)), g('BIT', 'In1', load(i))))
        break
    }
    s.outs.forEach((k, i) => (wires[k] = out[i]))
    // Resolve references to a feedback register's output, as in the canvas.
    for (const k of Object.keys(wires)) if (s.outs.includes(wires[k])) wires[k] = wires[wires[k]]
    library[s.name] = verify(s, { nodes, wires }, library)
  }
  assert.deepEqual(library.NOT.table, [1, 0])
  assert.equal(compile(levels[13], library.CPU.design, library).state, 8)
})
test('invalid designs reject missing wires, loops and hidden state', () => {
  const s = levels[0],
    nodes = [{ id: 'x', type: 'NAND' }]
  assert.throws(() => verify(s, { nodes, wires: {} }, {}), /Connect/)
  assert.throws(
    () => verify(s, { nodes, wires: { 'x.A': 'x.Y', 'x.B': 'A', Y: 'x.Y' } }, {}),
    /Feedback/,
  )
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
test('100,000 NAND gates in reverse dependency order', () => {
  const nodes = [],
    wires = {}
  let v = 'A'
  for (let i = 0; i < 100000; i++) {
    const id = 'g' + i
    nodes.push({ id, type: 'NAND' })
    wires[id + '.A'] = wires[id + '.B'] = v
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

test('mixed large networks preserve ordering across generated blocks and NAND runs', () => {
  const inv = verify(
    levels[0],
    { nodes: [{ id: 'g', type: 'NAND' }], wires: { 'g.A': 'A', 'g.B': 'A', Y: 'g.Y' } },
    {},
  )
  const nodes = [],
    wires = {}
  let signal = 'A'
  for (let i = 0; i < 5001; i++) {
    const id = 'u' + i,
      type = i % 100 === 0 ? 'inv' : 'NAND'
    nodes.push({ id, type })
    wires[id + '.A'] = signal
    if (type === 'NAND') wires[id + '.B'] = signal
    signal = id + '.Y'
  }
  wires.Y = signal
  const vm = compile(levels[0], { nodes, wires }, { inv })
  assert.equal(vm.run(1), 0)
  assert.equal(vm.run(0), 1)
})
