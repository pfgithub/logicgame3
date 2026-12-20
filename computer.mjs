// The computer the course builds, as plain JavaScript: the levels use it as
// their specification, and the tests use it to check reference programs.
//
// An instruction is two bytes in memory, an opcode and an argument. The low
// four bits of the opcode name the operation, 0x10 makes the argument the
// value itself, and 0x20 adds X to it. Each instruction takes three ticks:
// fetch the opcode, fetch the argument, execute.

// The opcode of a mnemonic comes from its letters: the first XOR the last,
// low four bits, XOR 12. An assembler needs no table.
export const opcode = (m) => ((m.charCodeAt(0) ^ m.charCodeAt(2)) & 15) ^ 12
export const mnemonics = ['HLT', 'LDA', 'LSR', 'JZE', 'ADI', 'JPC', 'JMP', 'OUT', 'LDX', 'ADD', 'ORI', 'EOR', 'ANA', 'SUB', 'STA', 'GET']
export const op = Object.fromEntries(mnemonics.map((m) => [m, opcode(m)]))

// ALU operations: 0 add, 1 subtract, 2 AND, 3 OR, 4 XOR, 5 shift A right,
// 6 pass B, 7 pass A. C is the carry, or for subtract 1 when A ≥ B, or for
// the shift the bit shifted out; 0 otherwise. Z is 1 when Y is 0.
export function alu(a, b, f) {
  let y = 0,
    c = 0
  if (f === 0) (y = a + b), (c = y >> 8)
  else if (f === 1) (y = a - b), (c = +(a >= b))
  else if (f === 2) y = a & b
  else if (f === 3) y = a | b
  else if (f === 4) y = a ^ b
  else if (f === 5) (y = a >> 1), (c = a & 1)
  else if (f === 6) y = b
  else y = a
  y &= 255
  return { y, c, z: +(y === 0) }
}

// The control lines the instruction decoder drives for each operation.
export const controls = ['Alu0', 'Alu1', 'Alu2', 'LoadA', 'LoadX', 'UseX', 'SetC', 'Store', 'Jump', 'JumpZ', 'JumpC', 'Get', 'Put', 'Halt']
const lines = {
  HLT: { Halt: 1 },
  LDA: { alu: 6, LoadA: 1 },
  LSR: { alu: 5, LoadA: 1, SetC: 1 },
  JZE: { JumpZ: 1 },
  ADI: { alu: 0, UseX: 1, LoadX: 1, SetC: 1 },
  JPC: { JumpC: 1 },
  JMP: { Jump: 1 },
  OUT: { Put: 1 },
  LDX: { alu: 6, LoadX: 1 },
  ADD: { alu: 0, LoadA: 1, SetC: 1 },
  ORI: { alu: 3, LoadA: 1 },
  EOR: { alu: 4, LoadA: 1 },
  ANA: { alu: 2, LoadA: 1 },
  SUB: { alu: 1, LoadA: 1, SetC: 1 },
  STA: { Store: 1 },
  GET: { alu: 6, LoadA: 1, Get: 1 },
}
// The decoder's outputs for a four-bit operation, as one word.
export function decode(o) {
  const l = lines[mnemonics.find((m) => opcode(m) === o)]
  let w = l.alu ?? 0
  controls.forEach((k, i) => {
    if (i > 2 && l[k]) w |= 1 << i
  })
  return w
}

export const cpuStart = () => ({ pc: 0, a: 0, x: 0, ir: 0, ar: 0, c: 0, z: 0, ph: 0 })
// What the CPU drives this tick, given the key latch and Reset. None of it
// depends on the byte memory returns.
export function cpuOut(st, ready, reset) {
  const o = st.ir & 15,
    exec = st.ph === 2,
    addr = exec ? (st.ar + (st.ir & 32 ? st.x : 0)) & 255 : st.pc
  const is = (m) => exec && o === op[m]
  return {
    addr,
    data: st.a,
    store: +(is('STA') && !reset),
    take: +(is('GET') && ready && !reset),
    print: +(is('OUT') && !reset),
    wait: +(is('GET') && !ready),
    halt: +is('HLT'),
  }
}
export function cpuNext(st, mem, key, ready, reset) {
  if (reset) return { ...st, pc: 0, ph: 0 }
  const n = { ...st }
  if (st.ph === 0) return { ...n, ir: mem, pc: (st.pc + 1) & 255, ph: 1 }
  if (st.ph === 1) return { ...n, ar: mem, pc: (st.pc + 1) & 255, ph: 2 }
  const o = st.ir & 15,
    addr = (st.ar + (st.ir & 32 ? st.x : 0)) & 255,
    v = st.ir & 16 ? addr : mem
  const m = mnemonics.find((k) => opcode(k) === o)
  if (m === 'HLT' || (m === 'GET' && !ready)) return n
  n.ph = 0
  const l = lines[m]
  if (l.Jump || (l.JumpZ && st.z) || (l.JumpC && st.c)) n.pc = addr
  if (l.LoadA || l.LoadX) {
    const r = alu(l.UseX ? st.x : st.a, m === 'GET' ? key : v, l.alu)
    if (l.LoadA) n.a = r.y
    else n.x = r.y
    n.z = r.z
    if (l.SetC) n.c = r.c
  }
  return n
}

// The machine: CPU, 256 bytes of memory, a key latch and the hex loader.
// Pins: Key0–6 and Press type a key, Run runs the CPU. While Run is low the
// CPU is held at address 0 and keys go to the loader, which echoes them:
// '@' and two hex digits set its address, and every other pair of hex
// digits writes a byte there and moves on.
export const machineStart = () => ({
  cpu: cpuStart(),
  ram: new Uint8Array(256),
  code: 0,
  ready: 0,
  addr: 0,
  hi: 0,
  half: 0,
  at: 0,
})
export const hexValue = (k) => (k >= 48 && k <= 57 ? k - 48 : k >= 65 && k <= 70 ? k - 55 : -1)
// Outputs: Char0–6, Print, Wait, Halt.
export function machineView(m, bits) {
  const key = bits & 127,
    press = (bits >> 7) & 1,
    run = (bits >> 8) & 1
  const o = cpuOut(m.cpu, m.ready, !run)
  const char = run ? o.data & 127 : key,
    print = run ? o.print : press
  return char | (print << 7) | (o.wait << 8) | (o.halt << 9)
}
export function machineStep(m, bits) {
  const key = bits & 127,
    press = (bits >> 7) & 1,
    run = (bits >> 8) & 1
  const o = cpuOut(m.cpu, m.ready, !run),
    mem = m.ram[o.addr]
  const n = { ...m, cpu: cpuNext(m.cpu, mem, m.code, m.ready, !run) }
  if (run && o.store) n.ram[o.addr] = o.data
  if (press && run) Object.assign(n, { code: key, ready: 1 })
  else if (o.take) n.ready = 0
  if (press && !run) {
    const h = hexValue(key)
    if (key === 64) Object.assign(n, { at: 1, half: 0 })
    else if (h < 0) n.half = 0
    else if (!m.half) Object.assign(n, { hi: h, half: 1 })
    else {
      const b = (m.hi << 4) | h
      n.half = 0
      if (m.at) Object.assign(n, { addr: b, at: 0 })
      else {
        n.ram[m.addr] = b
        n.addr = (m.addr + 1) & 255
      }
    }
  }
  return n
}

// Assemble source in the course's syntax: one instruction a line, as
// MNEMONIC [#]HH[,X]. The tests' reference programs may also use labels
// ("loop:"), a label as an argument, 'c' for a character, ORG HH and DB.
export function assemble(source, origin = 0) {
  const lines = source
    .split('\n')
    .map((l) => l.replace(/;.*/, '').trim())
    .filter(Boolean)
  const labels = {},
    out = []
  let second = false
  for (const pass of [0, 1]) {
    second = pass === 1
    let at = origin
    for (const line of lines) {
      const label = line.match(/^(\w+):\s*(.*)$/)
      const body = label ? label[2] : line
      if (label && pass === 0) {
        if (label[1] in labels) throw Error('Duplicate label ' + label[1])
        labels[label[1]] = at
      }
      if (!body) continue
      const [m, arg = ''] = body.split(/\s+(.*)/)
      if (m === 'ORG') {
        at = parseInt(arg, 16)
        continue
      }
      if (m === 'DB') {
        for (const v of arg.match(/'[^']*'|[^,\s]+/g)) {
          const bytes = v[0] === "'" ? [...v.slice(1, -1)].map((c) => c.charCodeAt(0)) : [value(v)]
          for (const b of bytes) out[at++] = b
        }
        continue
      }
      if (!(m in op)) throw Error('Unknown mnemonic ' + m)
      const imm = arg.startsWith('#'),
        idx = /,X$/i.test(arg),
        a = arg.replace(/^#/, '').replace(/,X$/i, '')
      out[at++] = op[m] | (imm ? 16 : 0) | (idx ? 32 : 0)
      out[at++] = a ? value(a) : 0
    }
  }
  function value(v) {
    if (v[0] === "'") return v.charCodeAt(1)
    if (v in labels) return labels[v]
    if (/^[0-9A-F]{1,2}$/i.test(v)) return parseInt(v, 16)
    if (!second) return 0
    throw Error('Unknown argument ' + v)
  }
  return Array.from(out, (b) => b ?? 0)
}
