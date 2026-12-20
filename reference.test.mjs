// A reference solution for every hardware level, built only from NOT gates,
// joined wires, Delays and earlier levels as chips, checked by the same
// verifier as the game's. Program levels are checked by running reference
// programs on the course's computer model, and one on the circuit itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile, verify, analyze, programReport } from './engine.mjs'
import { levels, byId } from './levels.mjs'
import { panelFor } from './panels.mjs'
import { assemble } from './computer.mjs'

// A netlist under construction. A signal is a source name, or an array of
// them joined into one wire, which is on when any of them is.
function net() {
  const nodes = [],
    wires = {}
  let n = 0
  const flat = (x) => (Array.isArray(x) ? x.flatMap(flat) : [x])
  const part = (type, pins) => {
    const id = 'n' + n++
    nodes.push({ id, type })
    for (const [k, v] of Object.entries(pins)) {
      const list = flat(v)
      wires[id + '.' + k] = list.length === 1 ? list[0] : list
    }
    return id
  }
  const self = {
    nodes,
    wires,
    part,
    not: (a) => part('NOT', { A: a }) + '.Y',
    or: (...xs) => flat(xs),
    and: (...xs) => (xs.length === 1 ? xs[0] : self.not(xs.map(self.not))),
    nor: (...xs) => self.not(xs),
    delay: (d) => part('DELAY', { D: d }) + '.Q',
    // A Delay whose input is wired later, for loops.
    loop() {
      const id = part('DELAY', {})
      return { q: id + '.Q', set: (d) => (wires[id + '.D'] = flat(d).length === 1 ? flat(d)[0] : flat(d)) }
    },
    // A chip from an earlier level: pins by name, outputs by name.
    chip(type, pins) {
      build(byId[type])
      const id = part(type, pins)
      return (k) => id + '.' + k
    },
    out(k, v) {
      const list = flat(v)
      wires[k] = list.length === 1 ? list[0] : list
    },
    eq: (bits, value) => self.and(...bits.map((b, i) => ((value >> i) & 1 ? b : self.not(b)))),
  }
  return self
}
const pins = (p, n, from = 0) => Array.from({ length: n }, (_, i) => p + (from + i))
const assign = (names, values) => Object.fromEntries(names.map((k, i) => [k, values[i]]))

// Solutions, by level id: each builds a netlist for its level.
const lib = {}
const solve = {
  or: (N) => N.out('Y', N.or('A', 'B')),
  not: (N) => N.out('Y', N.not('A')),
  oneway(N) {
    N.out('Z', 'A')
    N.out('Y', N.or('B', N.part('DIODE', { A: 'A' }) + '.Y'))
  },
  nor: (N) => N.out('Y', N.nor('A', 'B')),
  delay: (N) => N.out('Y', N.delay('A')),
  and: (N) => N.out('Y', N.and('A', 'B')),
  blink(N) {
    const d = N.loop()
    d.set(N.not(d.q))
    N.out('Y', d.q)
  },
  xor(N) {
    const a = N.chip('and', { A: 'A', B: 'B' }),
      o = N.chip('nor', { A: 'A', B: 'B' })
    N.out('Y', N.chip('nor', { A: a('Y'), B: o('Y') })('Y'))
  },
  mux: (N) => N.out('Y', N.or(N.and('A', N.not('Sel')), N.and('B', 'Sel'))),
  dec2(N) {
    for (let i = 0; i < 4; i++) N.out('S' + i, N.eq(['D0', 'D1'], i))
  },
  toggle(N) {
    const d = N.loop()
    d.set(N.chip('xor', { A: d.q, B: 'T' })('Y'))
    N.out('Q', d.q)
  },
  half(N) {
    N.out('Sum', N.chip('xor', { A: 'A', B: 'B' })('Y'))
    N.out('Cout', N.chip('and', { A: 'A', B: 'B' })('Y'))
  },
  full(N) {
    const a = N.chip('half', { A: 'A', B: 'B' }),
      b = N.chip('half', { A: a('Sum'), B: 'Cin' })
    N.out('Sum', b('Sum'))
    N.out('Cout', N.or(a('Cout'), b('Cout')))
  },
  add4(N) {
    let c = 'Cin'
    for (let i = 0; i < 4; i++) {
      const f = N.chip('full', { A: 'A' + i, B: 'B' + i, Cin: c })
      N.out('S' + i, f('Sum'))
      c = f('Cout')
    }
    N.out('Cout', c)
  },
  add8(N) {
    let c = 'Cin'
    for (const h of [0, 4]) {
      const f = N.chip('add4', { ...assign(pins('A', 4), pins('A', 4, h)), ...assign(pins('B', 4), pins('B', 4, h)), Cin: c })
      for (let i = 0; i < 4; i++) N.out('S' + (h + i), f('S' + i))
      c = f('Cout')
    }
    N.out('Cout', c)
  },
  addsub(N) {
    const B = pins('B', 8).map((b) => N.chip('xor', { A: b, B: 'Sub' })('Y'))
    const f = N.chip('add8', { ...assign(pins('A', 8), pins('A', 8)), ...assign(pins('B', 8), B), Cin: 'Sub' })
    for (let i = 0; i < 8; i++) N.out('S' + i, f('S' + i))
    N.out('C', f('Cout'))
  },
  cmp(N) {
    const f = N.chip('addsub', { ...assign(pins('A', 8), pins('A', 8)), ...assign(pins('B', 8), pins('B', 8)), Sub: '1' })
    const eq = N.nor(...pins('S', 8).map((k) => f(k)))
    N.out('Eq', eq)
    N.out('Gt', N.and(f('C'), N.not(eq)))
  },
  demux(N) {
    N.out('Y0', N.and('D', N.not('Sel')))
    N.out('Y1', N.and('D', 'Sel'))
  },
  mux8(N) {
    for (let i = 0; i < 8; i++) N.out('Y' + i, N.chip('mux', { A: 'A' + i, B: 'B' + i, Sel: 'Sel' })('Y'))
  },
  dec4(N) {
    const lo = N.chip('dec2', { D0: 'D0', D1: 'D1' }),
      hi = N.chip('dec2', { D0: 'D2', D1: 'D3' })
    for (let i = 0; i < 16; i++) N.out('S' + i, N.and(lo('S' + (i & 3)), hi('S' + (i >> 2))))
  },
  dec8(N) {
    const lo = N.chip('dec4', assign(pins('D', 4), pins('D', 4))),
      hi = N.chip('dec4', assign(pins('D', 4), pins('D', 4, 4)))
    for (let i = 0; i < 256; i++) N.out('S' + i, N.and(lo('S' + (i & 15)), hi('S' + (i >> 4))))
  },
  bit(N) {
    const d = N.loop()
    d.set(N.chip('mux', { A: d.q, B: 'D', Sel: 'Load' })('Y'))
    N.out('Q', d.q)
  },
  reg8(N) {
    for (let i = 0; i < 8; i++) N.out('Q' + i, N.chip('bit', { D: 'D' + i, Load: 'Load' })('Q'))
  },
  count(N) {
    // The register's own output, through an adder and a selector.
    const r = N.chip('reg8', { Load: '1' }),
      q = pins('Q', 8).map((k) => r(k))
    const sum = N.chip('add8', { ...assign(pins('A', 8), q), ...assign(pins('B', 8), Array(8).fill('0')), Cin: 'Inc' })
    const next = N.chip('mux8', { ...assign(pins('A', 8), pins('S', 8).map((k) => sum(k))), ...assign(pins('B', 8), pins('D', 8)), Sel: 'Load' })
    for (let i = 0; i < 8; i++) {
      N.wires[r('D' + i)] = next('Y' + i)
      N.out('Q' + i, q[i])
    }
  },
  ram16(N) {
    const dec = N.chip('dec4', assign(pins('D', 4), pins('A', 4)))
    let words = []
    for (let i = 0; i < 16; i++) {
      const r = N.chip('reg8', { ...assign(pins('D', 8), pins('D', 8)), Load: N.and(dec('S' + i), 'Write') })
      words.push(pins('Q', 8).map((k) => r(k)))
    }
    for (let level = 0; words.length > 1; level++)
      words = Array.from({ length: words.length / 2 }, (_, i) => {
        const m = N.chip('mux8', { ...assign(pins('A', 8), words[2 * i]), ...assign(pins('B', 8), words[2 * i + 1]), Sel: 'A' + level })
        return pins('Y', 8).map((k) => m(k))
      })
    words[0].forEach((w, i) => N.out('Q' + i, w))
  },
  ram(N) {
    const dec = N.chip('dec4', assign(pins('D', 4), pins('A', 4, 4)))
    let words = []
    for (let i = 0; i < 16; i++) {
      const r = N.chip('ram16', { ...assign(pins('D', 8), pins('D', 8)), ...assign(pins('A', 4), pins('A', 4)), Write: N.and(dec('S' + i), 'Write') })
      words.push(pins('Q', 8).map((k) => r(k)))
    }
    for (let level = 4; words.length > 1; level++)
      words = Array.from({ length: words.length / 2 }, (_, i) => {
        const m = N.chip('mux8', { ...assign(pins('A', 8), words[2 * i]), ...assign(pins('B', 8), words[2 * i + 1]), Sel: 'A' + level })
        return pins('Y', 8).map((k) => m(k))
      })
    words[0].forEach((w, i) => N.out('Q' + i, w))
  },
  bar(N) {
    N.out('L0', N.or('D0', 'D1'))
    N.out('L1', 'D1')
    N.out('L2', N.and('D0', 'D1'))
  },
  digit(N, s) {
    const dec = N.chip('dec2', { D0: 'D0', D1: 'D1' })
    lamps(N, s, (x) => dec('S' + x), 4)
  },
  font(N, s) {
    const lo = N.chip('dec4', assign(pins('D', 4), pins('C', 4))),
      hi = N.chip('dec4', { D0: 'C4', D1: 'C5', D2: 'C6', D3: '0' })
    lamps(N, s, (c) => N.and(lo('S' + (c & 15)), hi('S' + (c >> 4))), 128)
  },
  hexkey(N) {
    const lo = N.chip('dec4', assign(pins('D', 4), pins('Key', 4))),
      hi = N.chip('dec4', { D0: 'Key4', D1: 'Key5', D2: 'Key6', D3: '0' })
    const line = [...'0123456789ABCDEF'].map((c) => {
      const k = c.charCodeAt(0)
      return N.and(lo('S' + (k & 15)), hi('S' + (k >> 4)))
    })
    for (let b = 0; b < 4; b++) N.out('V' + b, line.filter((_, v) => (v >> b) & 1))
    N.out('Hex', line)
  },
  keys(N) {
    for (let i = 0; i < 7; i++) N.out('C' + i, N.chip('bit', { D: 'Key' + i, Load: 'Press' })('Q'))
    const r = N.loop()
    r.set(N.or('Press', N.and(r.q, N.not('Take'))))
    N.out('Ready', r.q)
  },
  cell(N) {
    const load = N.or('Clear', N.and('Sel', 'Write')),
      off = N.not('Clear')
    const q = pins('C', 7).map((c) => N.chip('bit', { D: N.and(c, off), Load: load })('Q'))
    const f = N.chip('font', assign(pins('C', 7), q))
    for (let i = 0; i < 35; i++) N.out('P' + i, f('P' + i))
  },
  cursor(N) {
    const C = pins('C', 7)
    const pos = N.chip('reg8', { Load: '1' }),
      p = pins('Q', 8).map((k) => pos(k))
    const back = N.eq(C, 8),
      newline = N.eq(C, 10),
      printable = N.and(N.or('C5', 'C6'), N.not(N.eq(C, 127))),
      zero = N.nor(...p),
      clear = 'Clear',
      write = N.and('Write', N.not(clear))
    const at = N.chip('addsub', { ...assign(pins('A', 8), p), ...assign(pins('B', 8), [back, ...Array(7).fill('0')]), Sub: back })
    const atBits = pins('S', 8).map((k) => at(k))
    const sum = (b) => {
      const f = N.chip('add8', { ...assign(pins('A', 8), b), ...assign(pins('B', 8), Array(8).fill('0')), Cin: '1' })
      return pins('S', 8).map((k) => f(k))
    }
    const inc = sum(p),
      row = sum(p.map((x, i) => (i < 5 ? '1' : x)))
    const goBack = N.and(write, back, N.not(zero)),
      goOn = N.and(write, printable),
      goDown = N.and(write, newline)
    for (let i = 0; i < 8; i++) {
      const stay = N.and(p[i], N.nor(goBack, goOn, goDown, clear))
      N.wires[pos('D' + i)] = N.or(N.and(goOn, inc[i]), N.and(goBack, atBits[i]), N.and(goDown, row[i]), stay)
      N.out('Pos' + i, atBits[i])
    }
    for (let i = 0; i < 7; i++) N.out('W' + i, i === 5 ? N.or(back, N.and(C[i], N.not(back))) : N.and(C[i], N.not(back)))
    N.out('Put', N.or(goOn, goBack))
  },
  screen(N, s) {
    const cur = N.chip('cursor', { ...assign(pins('C', 7), pins('C', 7)), Write: 'Write', Clear: 'Clear' })
    const dec = N.chip('dec8', assign(pins('D', 8), pins('Pos', 8).map((k) => cur(k))))
    for (let g = 0; g < 256; g++) {
      const c = N.chip('cell', { ...assign(pins('C', 7), pins('W', 7).map((k) => cur(k))), Sel: dec('S' + g), Write: cur('Put'), Clear: 'Clear' })
      for (let i = 0; i < 35; i++) N.out('P' + (g * 35 + i), c('P' + i))
    }
  },
  alu(N) {
    const A = pins('A', 8),
      B = pins('B', 8),
      [f0, f1, f2] = ['F0', 'F1', 'F2']
    const arith = N.chip('addsub', { ...assign(pins('A', 8), A), ...assign(pins('B', 8), B), Sub: N.and(f0, N.not(f1), N.not(f2)) })
    const sel = (a, b, s) => {
      const m = N.chip('mux8', { ...assign(pins('A', 8), a), ...assign(pins('B', 8), b), Sel: s })
      return pins('Y', 8).map((k) => m(k))
    }
    const add = pins('S', 8).map((k) => arith(k))
    const and = A.map((a, i) => N.and(a, B[i])),
      or = A.map((a, i) => N.or(a, B[i])),
      xor = A.map((a, i) => N.chip('xor', { A: a, B: B[i] })('Y')),
      shr = [...A.slice(1), '0']
    const y = sel(sel(add, sel(and, or, f0), f1), sel(sel(xor, shr, f0), sel(B, A, f0), f1), f2)
    y.forEach((v, i) => N.out('Y' + i, v))
    N.out('C', N.or(N.and(arith('C'), N.not(f1), N.not(f2)), N.and('A0', N.eq([f0, f1, f2], 5))))
    N.out('Z', N.nor(...y))
  },
  decode(N) {
    const dec = N.chip('dec4', assign(pins('D', 4), pins('Op', 4)))
    for (const [i, k] of controlNames.entries()) N.out(k, opsWith(i).map((o) => dec('S' + o)))
  },
  cpu(N) {
    const reg = (d, load) => {
      const r = N.chip('reg8', { ...assign(pins('D', 8), d), Load: load })
      return pins('Q', 8).map((k) => r(k))
    }
    const bit = (d, load) => N.chip('bit', { D: d, Load: load })('Q')
    const reset = 'Reset',
      run = N.not(reset)
    const p0 = N.loop(),
      p1 = N.loop()
    const ph0 = N.nor(p0.q, p1.q),
      ph1 = p0.q,
      ph2 = p1.q
    const ir = reg(pins('Mem', 8), N.and(ph0, run)),
      ar = reg(pins('Mem', 8), N.and(ph1, run))
    const dec = N.chip('decode', assign(pins('Op', 4), ir.slice(0, 4))),
      c = (k) => dec(k)
    const stall = N.or(c('Halt'), N.and(c('Get'), N.not('Ready')))
    const go = N.and(ph2, N.not(stall), run)
    p0.set(N.and(ph0, run))
    p1.set(N.and(N.or(ph1, N.and(ph2, stall)), run))
    // A and X are loaded below; their outputs come first.
    const A = N.chip('reg8', { Load: N.and(go, c('LoadA')) }),
      X = N.chip('reg8', { Load: N.and(go, c('LoadX')) })
    const a = pins('Q', 8).map((k) => A(k)),
      x = pins('Q', 8).map((k) => X(k))
    const sum = N.chip('add8', { ...assign(pins('A', 8), ar), ...assign(pins('B', 8), x.map((b) => N.and(b, ir[5]))), Cin: '0' })
    const addr = pins('S', 8).map((k) => sum(k))
    const sel = (p, q, s) => {
      const m = N.chip('mux8', { ...assign(pins('A', 8), p), ...assign(pins('B', 8), q), Sel: s })
      return pins('Y', 8).map((k) => m(k))
    }
    const value = sel(pins('Mem', 8), addr, ir[4])
    const alu = N.chip('alu', {
      ...assign(pins('A', 8), sel(a, x, c('UseX'))),
      ...assign(pins('B', 8), sel(value, [...pins('Key', 7), '0'], c('Get'))),
      F0: c('Alu0'),
      F1: c('Alu1'),
      F2: c('Alu2'),
    })
    const y = pins('Y', 8).map((k) => alu(k))
    for (let i = 0; i < 8; i++) {
      N.wires[A('D' + i)] = y[i]
      N.wires[X('D' + i)] = y[i]
    }
    const C = bit(alu('C'), N.and(go, c('SetC'))),
      Z = bit(alu('Z'), N.and(go, N.or(c('LoadA'), c('LoadX'))))
    const taken = N.or(c('Jump'), N.and(c('JumpZ'), Z), N.and(c('JumpC'), C))
    const pc = N.chip('count', {
      ...assign(pins('D', 8), addr.map((b) => N.and(b, run))),
      Load: N.or(reset, N.and(go, taken)),
      Inc: N.and(N.or(ph0, ph1), run),
    })
    const pcq = pins('Q', 8).map((k) => pc(k))
    sel(pcq, addr, ph2).forEach((v, i) => N.out('Addr' + i, v))
    a.forEach((v, i) => N.out('Data' + i, v))
    N.out('Store', N.and(ph2, c('Store'), run))
    N.out('Take', N.and(ph2, c('Get'), 'Ready', run))
    N.out('Print', N.and(ph2, c('Put'), run))
    N.out('Wait', N.and(ph2, c('Get'), N.not('Ready')))
    N.out('Halt', N.and(ph2, c('Halt')))
  },
  computer(N) {
    const cpu = N.chip('cpu', { Reset: 'Reset' }),
      latch = N.chip('keys', { ...assign(pins('Key', 7), pins('Key', 7)), Press: 'Press', Take: cpu('Take') })
    const sel = (p, q, s) => {
      const m = N.chip('mux8', { ...assign(pins('A', 8), p), ...assign(pins('B', 8), q), Sel: s })
      return pins('Y', 8).map((k) => m(k))
    }
    const ram = N.chip('ram', {
      ...assign(pins('A', 8), sel(pins('Addr', 8).map((k) => cpu(k)), pins('LA', 8), 'Reset')),
      ...assign(pins('D', 8), sel(pins('Data', 8).map((k) => cpu(k)), pins('LD', 8), 'Reset')),
      Write: N.or(cpu('Store'), N.and('Reset', 'LW')),
    })
    for (let i = 0; i < 8; i++) N.wires[cpu('Mem' + i)] = ram('Q' + i)
    for (let i = 0; i < 7; i++) N.wires[cpu('Key' + i)] = latch('C' + i)
    N.wires[cpu('Ready')] = latch('Ready')
    for (let i = 0; i < 7; i++) N.out('C' + i, cpu('Data' + i))
    for (const k of ['Print', 'Wait', 'Halt']) N.out(k, cpu(k))
  },
  machine(N) {
    const K = pins('Key', 7),
      run = 'Run',
      hold = N.not(run)
    const hk = N.chip('hexkey', assign(K, K)),
      hex = hk('Hex'),
      v = pins('V', 4).map((k) => hk(k))
    const at = N.eq(K, 64),
      typed = N.and('Press', hold)
    const half = N.chip('bit', { Load: typed }),
      mark = N.chip('bit', { Load: N.and(typed, N.or(at, N.and(hex, half('Q')))) })
    N.wires[half('D')] = N.and(hex, N.not(half('Q')))
    N.wires[mark('D')] = at
    const hi = v.map((b) => N.chip('bit', { D: b, Load: N.and(typed, hex, N.not(half('Q'))) })('Q'))
    const byte = [...v, ...hi],
      second = N.and(typed, hex, half('Q'))
    const addr = N.chip('count', { ...assign(pins('D', 8), byte), Load: N.and(second, mark('Q')), Inc: N.and(second, N.not(mark('Q'))) })
    const comp = N.chip('computer', {
      ...assign(K, K),
      Press: N.and('Press', run),
      Reset: hold,
      ...assign(pins('LA', 8), pins('Q', 8).map((k) => addr(k))),
      ...assign(pins('LD', 8), byte),
      LW: N.and(second, N.not(mark('Q'))),
    })
    const show = (p, q) => N.or(N.and(p, hold), N.and(q, run))
    for (let i = 0; i < 7; i++) N.out('Char' + i, show(K[i], comp('C' + i)))
    N.out('Print', show('Press', comp('Print')))
    N.out('Wait', comp('Wait'))
    N.out('Halt', comp('Halt'))
  },
}
import { controls as controlNames, decode } from './computer.mjs'
const opsWith = (i) => Array.from({ length: 16 }, (_, o) => o).filter((o) => (decode(o) >> i) & 1)
// Lamps lit by decoded lines: line(x) for each input value x below n.
function lamps(N, s, line, n) {
  const want = Array.from({ length: n }, (_, x) => BigInt(s.fn(x)))
  const lines = want.map((_, x) => (want[x] ? line(x) : null))
  s.outs.forEach((k, i) => {
    const on = lines.filter((l, x) => l && (want[x] >> BigInt(i)) & 1n)
    N.out(k, on.length ? on : '0')
  })
}

// Build every level in course order, each one a chip for the levels after.
const built = {}
function build(s) {
  if (built[s.id]) return built[s.id]
  const N = net()
  solve[s.id](N, s)
  const design = { ports: {}, nodes: N.nodes, wires: N.wires, tiles: null }
  if (s.panel) design.panel = panelFor(s, ...s.panel)
  const c = { ins: s.ins, outs: s.outs, name: s.name, design }
  // Small stateless chips run as tables, as they do in the game.
  const vm = compile(s, design, lib)
  if (!vm.state && s.ins.length <= 10 && s.outs.length <= 32) {
    c.table = Array.from({ length: 2 ** s.ins.length }, (_, i) => vm.run(i))
    c.delay = vm.depth
  }
  lib[s.id] = c
  return (built[s.id] = design)
}

for (const s of levels.filter((l) => !l.program && !l.sandbox))
  test('the reference solution passes ' + s.name, () => {
    assert.ok(solve[s.id], 'no reference solution for ' + s.id)
    const design = build(s)
    const report = analyze(s, design, lib)
    assert.equal(report.error, undefined, report.error)
    verify(s, design, lib, report)
  })

// The course's programs, run on the machine level's own model.
const sources = (id) => {
  let src = readFileSync(new URL('./programs/' + id + '.asm', import.meta.url), 'utf8')
  if (/\bprint\b/.test(src)) src += readFileSync(new URL('./programs/print.asm', import.meta.url), 'utf8')
  return assemble(src)
}
const reference = {
  hello: sources('hello'),
  echo: sources('echo'),
  hexbin: sources('hexbin'),
  asm: assemble('JMP 80\n' + readFileSync(new URL('./programs/assembler.asm', import.meta.url), 'utf8')),
  countdown: sources('countdown'),
  fib: sources('fib'),
  mul: sources('mul'),
  div: sources('div'),
  primes: sources('primes'),
  reverse: sources('reverse'),
  sort: sources('sort'),
}
export function modelVm(bytes) {
  const M = byId.machine
  let m
  return {
    missing: [],
    reset() {
      m = M.step(undefined, 0)
      m.ram.set(bytes.slice(0, 256))
    },
    run(bits, tick) {
      const v = M.view(m, bits)
      if (tick) m = M.step(m, bits)
      return v
    },
  }
}
for (const s of levels.filter((l) => l.program))
  test('the reference program passes ' + s.name, () => {
    assert.ok(reference[s.id], 'no reference program for ' + s.id)
    const report = programReport(s, null, {}, modelVm(reference[s.id]))
    assert.equal(report.error, '', report.error)
  })

test('the reference machine runs a program typed into it', () => {
  // Type HELLO in hex through the loader, then run it on the circuit.
  const s = byId.machine,
    design = build(s),
    vm = compile(s, design, lib)
  const hex = reference.hello.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('')
  for (const c of hex) {
    vm.run(128 | c.charCodeAt(0), true)
    vm.run(0, true)
  }
  let text = ''
  for (let t = 0; t < 400; t++) {
    const r = vm.run(256, true)
    if (r & 128) text += String.fromCharCode(r & 127)
    if (r & 512) break
  }
  assert.equal(text, 'HELLO, WORLD!')
})
