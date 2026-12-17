const bus = (p, n = 4) => Array.from({ length: n }, (_, i) => p + i)
const A = bus('A'),
  B = bus('B'),
  Q = bus('Q'),
  D = bus('D')
export const projects = []
function add(name, title, needs, ins, outs, desc, hint, logic) {
  projects.push({
    name,
    title,
    needs: needs.split(' '),
    ins,
    outs,
    desc,
    hint,
    ...(typeof logic === 'function' ? { fn: logic } : logic),
  })
}
function wideCases() {
  const cases = [0n, 1n, 1n << 64n, 0xffffffffffffffffn, (1n << 65n) - 1n]
  for (let i = 0n; i < 32n; i++) {
    const bit = 1n << i
    cases.push(bit, bit << 32n, bit | (bit << 32n), (bit - 1n) | (1n << 64n), ((bit - 1n) << 32n) | 1n)
  }
  let x = 71n
  for (let i = 0; i < 1024; i++)
    cases.push((x = BigInt.asUintN(65, x * 6364136223846793005n + 1442695040888963407n)))
  return cases
}
add(
  'SLICE4',
  'Carry slice',
  'FULL',
  [...A, ...B, 'Cin'],
  [...bus('S'), 'Cout'],
  'Add A + B + Cin. Stack four copies of your full adder with bit 0 at the top.',
  'Expose A and B on the left, Sum on the right, Cin on top and Cout directly below. Adjacent pins connect automatically.',
  { fn: (x) => (x & 15) + ((x >> 4) & 15) + (x >> 8) },
)
add(
  'ADD32',
  '32-bit tower',
  'SLICE4',
  [...bus('A', 32), ...bus('B', 32), 'Cin'],
  [...bus('S', 32), 'Cout'],
  'Add two 32-bit words plus Cin. Stack eight carry slices. The last carry becomes bit 32.',
  'Each slice keeps its exact footprint. Stack places all copies and moves the external pins to their matching edges.',
  {
    vectors: wideCases,
    fn: (x) => (x & 0xffffffffn) + ((x >> 32n) & 0xffffffffn) + (x >> 64n),
  },
)
add(
  'DEMUX',
  'One to two',
  'AND',
  ['D', 'Sel'],
  ['L', 'R'],
  'Send D to L for Sel 0 or R for Sel 1. Keep the other side low.',
  'Gate D with Sel and its inverse.',
  (x) => (x & 1) << (x >> 1),
)
add(
  'CMP',
  'Magnitude',
  'XOR AND',
  [...A, ...B],
  ['Less', 'Equal', 'More'],
  'Compare unsigned A and B. Light exactly one result.',
  'The highest differing bit decides.',
  (x) => ((x & 15) < x >> 4 ? 1 : (x & 15) === x >> 4 ? 2 : 4),
)
add(
  'SHIFT',
  'Barrel shift',
  'MUX',
  [...D, 'N0', 'N1'],
  Q,
  'Shift D left by N positions. Discard overflow.',
  'Use a one-place stage and a two-place stage.',
  (x) => (x << (x >> 4)) & 15,
)
add(
  'DIV',
  'Clock divider',
  'XOR BIT',
  ['Enable'],
  ['Q'],
  'Toggle Q on each enabled tick.',
  'XOR the previous output with Enable.',
  { step: (s, x) => s ^ x },
)
add(
  'SERIAL',
  'Shift register',
  'BIT',
  ['In', 'Enable'],
  Q,
  'On Enable shift left and capture In at bit 0.',
  'Feed each bit into its neighbor.',
  { step: (s, x) => (x & 2 ? ((s << 1) | (x & 1)) & 15 : s) },
)
add(
  'LIGHTS',
  'Traffic signals',
  'DIV',
  ['Go'],
  ['Green', 'Amber', 'Red'],
  'While Go is high cycle green, green, amber, red. Pause otherwise.',
  'Decode the states of two counter bits.',
  { step: (s, x) => (s + x) % 4, view: (s) => [1, 1, 2, 4][s], panel: [1, 3] },
)
add(
  'DICE',
  'Rolling die',
  'COUNT CMP',
  ['Roll'],
  bus('Face', 3),
  'Show 1 through 6 repeatedly while Roll is high. Hold on release.',
  'Reset the counter after five. Add one to the display.',
  { step: (s, x) => (s + x) % 6, view: (s) => s + 1 },
)
add(
  'WATCH',
  'Stopwatch',
  'COUNT',
  ['Run', 'Reset'],
  [...bus('Units'), ...bus('Tens')],
  'Count 00 to 59 while running. Reset overrides Run.',
  'Carry after 9 and reset after 59.',
  { step: (s, x) => (x & 2 ? 0 : (s + x) % 60), view: (s) => (s % 10) + 16 * Math.floor(s / 10) },
)
add(
  'LOCK',
  'Combination lock',
  'SERIAL',
  ['Key', 'Enter', 'Reset'],
  ['Open'],
  'Open when the last four entered bits are 1,0,1,1. Reset clears the history.',
  'Compare your shift register with binary 1011.',
  { step: (s, x) => (x & 4 ? 0 : x & 2 ? (2 * s + (x & 1)) & 15 : s), view: (s) => +(s === 11) },
)
add(
  'BEAT',
  'Loop sequencer',
  'RAM COUNT',
  ['Play', 'Record', 'Note'],
  ['Pulse'],
  'Loop over four beats. Record replaces the current beat with Note. Play advances after recording.',
  'Wire a counter to memory. Use the low data bit for each beat.',
  {
    step: (s, x) =>
      ((s + (x & 1)) & 3) | ((x & 2 ? (s & ~(4 << (s & 3))) | ((x & 4) << (s & 3)) : s) & 60),
    view: (s) => (s >> (2 + (s & 3))) & 1,
  },
)
add(
  'PAD',
  'Pixel tablet',
  'RAM DEC',
  ['X0', 'X1', 'Y0', 'Y1', 'Ink', 'Write'],
  bus('P', 16),
  'Draw on a 4 × 4 lamp surface. Write stores Ink at X,Y.',
  'Decode the four address bits. Give every lamp a loadable bit.',
  {
    panel: [4, 4],
    step: (s, x) => (x & 32 ? (s & ~(1 << (x & 15))) | (((x >> 4) & 1) << (x & 15)) : s),
  },
)
add(
  'BALL',
  'Bouncing light',
  'COUNT DEC',
  ['Run'],
  bus('P', 8),
  'Bounce one light from 0 to 7 and back while running.',
  'Store a direction bit and reverse at the ends.',
  { panel: [8, 1], step: (s, x) => (s + x) % 14, view: (s) => 1 << Math.min(s, 14 - s) },
)
add(
  'RALLY',
  'Return rally',
  'BALL BIT',
  ['Left', 'Right', 'Reset'],
  [...bus('P', 8), 'Miss'],
  'Play on eight lamps. Start moving right from 0. Hold the matching arrow at each arrival on 7 or 0. A miss lights only Miss until Reset.',
  'Add a stopped state to BALL. Use Play and the arrow keys to try your circuit.',
  {
    panel: [9, 1],
    keys: ['ArrowLeft', 'ArrowRight'],
    step: (s, x) =>
      x & 4
        ? 0
        : s === 15 || (s === 7 && !(x & 2)) || (s === 14 && !(x & 1))
          ? 15
          : s === 14
            ? 1
            : s + 1,
    view: (s) => (s === 15 ? 256 : 1 << (s === 14 ? 0 : Math.min(s, 14 - s))),
  },
)
add(
  'TRIPLE',
  'Fixed function',
  'ADD4',
  D,
  Q,
  'Compute 3 × D + 7 modulo 16.',
  'Add D to a shifted copy, then add seven.',
  (x) => (3 * x + 7) & 15,
)
add(
  'MAC',
  'Configurable math',
  'TRIPLE MUX',
  [...D, ...B, 'Triple'],
  Q,
  'Compute D + B or, with Triple, 3 × D + B. Keep four bits.',
  'Select zero or twice D as a third addend.',
  (x) => ((x & 15) * (x & 256 ? 3 : 1) + ((x >> 4) & 15)) & 15,
)
add(
  'BANK',
  '16-word memory',
  'RAM DEMUX',
  [...D, ...bus('Addr'), 'Write'],
  Q,
  'Read any of 16 words. Write D on each tick with Write high.',
  'Select one of four RAM chips with the high address bits.',
  {
    step: (s, x) => {
      const i = BigInt(x & 240) >> 2n
      return x & 256 ? (BigInt(s) & ~(15n << i)) | (BigInt(x & 15) << i) : s
    },
    view: (s, x) => Number((BigInt(s) >> (BigInt(x & 240) >> 2n)) & 15n),
  },
)
add(
  'HEX',
  'Matrix keypad',
  'DEC',
  [...bus('Row'), ...bus('Col')],
  Q,
  'Encode one active row and column as row × 4 + column. With multiple contacts OR their binary indices.',
  'Row lines supply bits 2 and 3. Column lines supply 0 and 1.',
  (x) => +!!(x & 160) + 2 * !!(x & 192) + 4 * !!(x & 10) + 8 * !!(x & 12),
)
add(
  'PANEL',
  'Byte monitor',
  'BAR',
  bus('D', 8),
  bus('P', 8),
  'Build an eight-lamp instruction monitor. Place bit 7 at the left and bit 0 at the right.',
  'Wire D7 to the leftmost lamp and continue down to D0 on the right.',
  { panel: [8, 1], fn: (x) => parseInt(x.toString(2).padStart(8, '0').split('').reverse().join(''), 2) },
)
add(
  'CURSOR',
  'Memory editor',
  'COUNT BANK',
  ['Next', 'Back', 'Home', 'Enter'],
  [...bus('Addr'), 'Write'],
  'Home returns to 0. Otherwise Back decrements or Next or Enter advances, wrapping at 16. Enter writes at the old address.',
  'Use +15 to move back. Write follows Enter directly.',
  {
    step: (s, x) => (x & 4 ? 0 : (s + (x & 2 ? 15 : +!!(x & 9))) & 15),
    view: (s, x) => s + 2 * (x & 8),
  },
)
export const ops = ['JMP', 'LDI', 'ADD', 'XOR', 'JZ', 'IN', 'OUT', 'ST', 'LD', 'ADM', 'HLT']
add(
  'ASM',
  'Mnemonic encoder',
  'HEX DEC',
  ops,
  Q,
  'Assemble one active mnemonic into its opcode. From JMP through HLT the codes are 0 through 10. OR codes for simultaneous keys.',
  'For each output join isolated copies of keys whose index contains that bit.',
  (x) => ops.reduce((v, _, i) => (x & (1 << i) ? v | i : v), 0),
)
add(
  'CONTROL',
  'Instruction control',
  'CPU MAC',
  [...bus('Op'), 'Zero'],
  ['C0', 'C1', 'Immediate', 'Input', 'Memory', 'Store', 'Emit', 'Halt'],
  'Decode opcodes 0–10 in order. JMP, LDI, ADD, XOR use CPU modes 0–3 and Immediate. JZ jumps only if Zero. IN loads input, OUT emits Q, ST stores Q, LD loads memory, ADM adds memory. HLT and unused codes halt.',
  'Idle steps use CPU mode 2 with all data sources off to add zero. ST, OUT and Halt also use this mode.',
  (x) => [4, 5, 6, 7, x & 16 ? 4 : 2, 9, 66, 34, 17, 18, 130][x & 15] ?? 130,
)
// A one-hot mnemonic and a pair of keypad contacts remain held until
// the next edit. Read selects an external program address for execution.
export const contacts = (op, arg) =>
  ((1 << op) << 12) | ((1 << (arg >> 2)) << 4) | ((1 << (arg & 3)) << 8)
const encode = (name, x) => projects.find((s) => s.name === name).fn(x)
const word = (x) => (encode('ASM', (x >> 12) & 2047) << 4) | encode('HEX', (x >> 4) & 255)
const offset = (st, x) => BigInt((x & (1 << 23) ? x >> 24 : st.addr || 0) * 8)
add(
  'EDITOR',
  'Assembly editor',
  'CURSOR HEX ASM',
  ['Next', 'Back', 'Home', 'Enter', ...bus('Row'), ...bus('Col'), ...ops, 'Read', ...bus('PC')],
  [...bus('Code', 8), ...bus('Addr'), ...bus('Key', 8)],
  'Wire an editor with two BANKs. Key is the assembled byte, mnemonic high and keypad low. Enter writes both halves at Addr and advances the cursor. Code reads the stored byte. Read selects PC instead of Addr for display and execution.',
  'Use CURSOR for navigation and HEX and ASM for Key. Multiplex the address to both banks. Ignore navigation and writes while Read is high.',
  {
    step: (st, x) => {
      if (x & (1 << 23)) return st
      const i = offset(st, x),
        ram = st.ram || 0n
      return {
        addr: projects.find((s) => s.name === 'CURSOR').step(st.addr || 0, x & 15),
        ram: x & 8 ? (ram & ~(255n << i)) | (BigInt(word(x)) << i) : ram,
      }
    },
    view: (st, x) =>
      Number(((st.ram || 0n) >> offset(st, x)) & 255n) | ((st.addr || 0) << 8) | (word(x) << 12),
    vectors: () =>
      Array.from({ length: 1024 }, (_, i) => {
        const keys = contacts(i % 11, (i * 7 + (i >> 4)) % 16)
        if (i < 16) return keys | 8
        if (i < 32 || i % 5 === 0) return keys | (1 << 23) | ((i % 16) << 24) | (i & 15)
        return keys | [8, 2, 4, 1, 8, 8, 8, 2, 0][i % 9]
      }),
  },
)
// The stored-program computer, wired by hand from the CPU, CONTROL,
// EDITOR and BANK chips. With Run low the keypad edits memory and the next
// tick returns PC to 0. With Run high each tick executes the instruction at
// PC. On HLT nothing changes, so the machine stays halted until Run drops.
export const keypad = ['Next', 'Back', 'Home', 'Enter', ...bus('Row'), ...bus('Col'), ...ops]
export const machinePins = {
  ins: [...keypad, 'Run', ...bus('In')],
  outs: [...Q, ...bus('PC'), ...bus('Code', 8), ...bus('Addr'), ...bus('Key', 8), 'Out', 'Halt'],
}
export const pin = (name) => 1 << machinePins.outs.indexOf(name)
const level = (name) => projects.find((s) => s.name === name)
export const alu = (a, b, op) => [a, b, a + b, a ^ b][op] & 15
// Mode 0 jumps to D; the others put the ALU result in Q and advance PC.
export const cpuStep = (s, x) => alu(s & 15, x & 15, x >> 4) | ((x >> 4 ? ((s >> 4) + 1) & 15 : x & 15) << 4)
function machine(st, x) {
  const { ed = 0, bank = 0, cpu = 0 } = st || {},
    run = (x >> 23) & 1,
    pc = cpu >> 4,
    q = cpu & 15
  const edIn = (x & 0x7fffff) | (run << 23) | (pc << 24),
    shown = level('EDITOR').view(ed, edIn)
  const c = run ? level('CONTROL').fn((shown >> 4) & 15 | (q === 0 ? 16 : 0)) : 0
  return { ed, bank, cpu, run, q, edIn, shown, c }
}
// Appended to the course after the other levels, so saved indices stay put.
export const computerLevel = {
  name: 'COMPUTER',
  title: 'Stored-program computer',
  ins: machinePins.ins,
  outs: machinePins.outs,
  desc: 'With Run low, the keypad edits memory through the EDITOR and each tick returns PC to 0. With Run high, execute the instruction at PC on each tick, reading In for IN. Out is high while an OUT runs. On HLT change nothing and keep Halt high. Show Q, PC, Code, Addr and Key.',
  hint: 'Feed Code to CONTROL and Run to the EDITOR as Read. Select the CPU data from the operand, In or the BANK. While Run is low, or on HLT, make the CPU jump: to 0, or to PC itself.',
  step(st, x) {
    const m = machine(st, x)
    if (!m.run) return { ed: level('EDITOR').step(m.ed, m.edIn), bank: m.bank, cpu: m.q }
    if (m.c & 128) return { ed: m.ed, bank: m.bank, cpu: m.cpu }
    const arg = m.shown & 15,
      memory = level('BANK').view(m.bank, arg << 4)
    const d = (m.c & 4 ? arg : 0) | (m.c & 8 ? (x >> 24) & 15 : 0) | (m.c & 16 ? memory : 0)
    return {
      ed: m.ed,
      bank: m.c & 32 ? level('BANK').step(m.bank, m.q | (arg << 4) | 256) : m.bank,
      cpu: cpuStep(m.cpu, d | ((m.c & 3) << 4)),
    }
  },
  view(st, x) {
    const m = machine(st, x)
    return (m.cpu | ((m.shown & 0xfffff) << 8) | (m.c & 64 ? 1 << 28 : 0) | (m.c & 128 ? 1 << 29 : 0)) >>> 0
  },
  // Type random programs, then run each from PC 0 with a random input,
  // pressing keys while running to show they are ignored.
  vectors() {
    let seed = 4242
    const rnd = (n) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % n
    const list = []
    while (list.length < 2048) {
      list.push(4)
      for (let i = 3 + rnd(10); i--; ) {
        const r = rnd(10)
        list.push(r < 8 ? contacts(rnd(11), rnd(16)) | 8 : r === 8 ? 1 : 2)
      }
      const input = rnd(16) << 24
      list.push(input | contacts(rnd(11), rnd(16)))
      for (let i = 4 + rnd(40); i--; ) list.push(input | (1 << 23) | (rnd(4) ? 0 : contacts(rnd(11), rnd(16)) | 8))
    }
    return list
  },
}
// A program level runs the computer placed on the board, through the same
// pins. Each input starts from the design's saved state: one tick with Run
// low returns PC to 0, then the machine runs until Halt.
function program(name, title, needs, desc, hint, fn) {
  add(name, title, needs, machinePins.ins, machinePins.outs, desc, hint, { program: true, fn })
}
program(
  'ECHO',
  'First boot',
  'COMPUTER',
  'Write a program that emits the input once and halts. The machine restarts for each input.',
  'Enter IN, OUT, HLT. Each instruction takes one clock.',
  (x) => [x],
)
program(
  'BLINK',
  'Beacon',
  'ECHO',
  'Emit four pairs of 0 and 15, then halt.',
  'Toggle all bits with XOR F. You can use a counter in memory.',
  () => [0, 15, 0, 15, 0, 15, 0, 15],
)
program(
  'FORMULA',
  'Software arithmetic',
  'ECHO TRIPLE',
  'Emit 3 × input + 7 modulo 16 and halt. Use the same computer.',
  'Read the input, store it, then use ADM twice.',
  (x) => [(3 * x + 7) & 15],
)
program(
  'DOWN',
  'Countdown',
  'ECHO',
  'Emit the input and count down through zero. Halt after emitting zero.',
  'JZ tests the accumulator. Add F to subtract one.',
  (x) => Array.from({ length: x + 1 }, (_, i) => x - i),
)
program(
  'FIB',
  'Fibonacci',
  'DOWN',
  'Emit the first ten Fibonacci terms, starting with 0, 1. Keep the low four bits and halt.',
  'Keep two terms and a loop counter in separate memory words.',
  () => [0, 1, 1, 2, 3, 5, 8, 13, 5, 2],
)
program(
  'SQUARE',
  'Square loop',
  'FORMULA DOWN',
  'Emit the square of the input modulo 16 and halt.',
  'Repeatedly add the input to a running total. Handle zero.',
  (x) => [(x * x) % 16],
)
add(
  'MUL',
  'Hardware sprint',
  'SQUARE SHIFT CMP',
  [...A, ...B],
  Q,
  'Return A × B modulo 16 in a single combinational pass. Try to reduce occupied tiles and depth.',
  'Gate shifted copies of A with bits of B. Compare your score after each revision.',
  (x) => ((x & 15) * (x >> 4)) & 15,
)

// Exercise sustained runs, carries and full memory sweeps before the seeded
// test tail. Frequent random resets alone rarely reach the deepest states.
const run = (n, x) => Array(n).fill(x)
const sweep = Array.from({ length: 16 }, (_, i) => i)
const starts = {
  COUNT: [...run(18, 1), 0, 3],
  WATCH: [...run(62, 1), 0, 3],
  RALLY: [...run(7, 0), 2, ...run(6, 0), 1, ...run(9, 0), 4],
  BANK: [...sweep.map((i) => 256 + i * 16 + 15 - i), ...sweep.map((i) => i * 16)],
  PAD: [...sweep.map((i) => 48 + i), ...sweep.map((i) => 32 + i)],
  CURSOR: [...run(17, 8), 4, 2, 2, 1, 4],
}
export const counterStart = starts.COUNT

add(
  'PADDLE',
  'Paddle control',
  'DIV DEC',
  ['Left', 'Right', 'Reset'],
  bus('P'),
  'Move one lamp left or right on a four-lamp strip. Use the arrow keys. Wrap at the ends. Both buttons together hold position. Reset returns to 0.',
  'Use a two-bit counter. Add 3 to move left. Decode the stored position.',
  {
    panel: [4, 1],
    keys: ['ArrowLeft', 'ArrowRight'],
    step: (s, x) => (x & 4 ? 0 : (s + ((x >> 1) & 1) - (x & 1)) & 3),
    view: (s) => 1 << s,
  },
)
const paddle = projects.at(-1)
const bounce = [0, 1, 2, 3, 2, 1]
add(
  'COURT',
  'Two-player court',
  'RALLY PADDLE PAD',
  ['TopL', 'TopR', 'BottomL', 'BottomR', 'Reset'],
  bus('P', 24),
  'Build a 4 × 6 court. Move the top paddle with A/D and the bottom with arrows. The ball travels diagonally from (0,1) toward (3,4) and back. Match its column at each end before the tick or it vanishes until Reset.',
  'Place PADDLE strips on the outside rows. Decode a six-step counter to drive the four diagonal lamps. Test the current paddle position before moving. Hold Reset to restart.',
  {
    panel: [4, 6],
    keys: ['a', 'd', 'ArrowLeft', 'ArrowRight'],
    start: [8, 8, 8, 0, 0, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 16],
    step: (s, x) => {
      if (x & 16) return 0
      const t = s & 3,
        b = (s >> 2) & 3,
        phase = (s >> 4) & 7
      const miss = phase === 6 || (phase === 3 && b !== 3) || (phase === 0 && !!(s & 128) && t !== 0)
      return (
        paddle.step(t, x & 3) |
        (paddle.step(b, (x >> 2) & 3) << 2) |
        ((miss ? 6 : (phase + 1) % 6) << 4) |
        128
      )
    },
    view: (s) => {
      const pos = bounce[(s >> 4) & 7]
      return (
        paddle.view(s & 3) |
        (paddle.view((s >> 2) & 3) << 20) |
        (pos === undefined ? 0 : 1 << (4 + 5 * pos))
      )
    },
  },
)
program(
  'CHASE',
  'Software animation',
  'BLINK BALL',
  'Animate one light across four outputs and back. Emit 1, 2, 4, 8, 4, 2, 1 and halt.',
  'Treat each emitted value as a row of four lamps. Watch the output monitor while running.',
  () => [1, 2, 4, 8, 4, 2, 1],
)

for (const s of projects) if (starts[s.name]) s.start = starts[s.name]
