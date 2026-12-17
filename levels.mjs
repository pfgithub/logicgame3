import { projects, counterStart, computerLevel, alu, cpuStep } from './projects.mjs'
const bits = (x, n = 4) => Array.from({ length: n }, (_, i) => x + i)
const A = bits('A'),
  B = bits('B'),
  D = bits('D'),
  Q = bits('Q'),
  sum = bits('S')
const abc = ['A', 'B', 'Cin'],
  ab = abc.slice(0, 2),
  carry = ['Sum', 'Cout']
const ascii = (x) => [32, 65, 66, 67][x]
export const levels = [
  [
    'OR',
    ab,
    ['Y'],
    'Turn on Y when either switch is on. Press W for the Wire tool and draw from beside B up to the blue wire to join them.',
    'A is already connected to Y. End a wire from B anywhere on that wire. A dot marks the join.',
    (x) => +(x !== 0),
  ],
  [
    'NOR',
    ab,
    ['Y'],
    'Turn on Y only when both switches are off. NOT flips a signal from 0 to 1 or 1 to 0.',
    'Join both switches at the input of one NOT. Connect its output to Y.',
    (x) => +(x === 0),
  ],
  [
    'AND',
    ab,
    ['Y'],
    'Output 1 only when both inputs are 1.',
    'Flip each input with NOT. Join those signals and flip the result.',
    (x) => +(x === 3),
  ],
  [
    'XOR',
    ab,
    ['Y'],
    'Output 1 when exactly one input is 1.',
    'Use AND to detect both switches on. Invert that signal and AND it with the OR of the switches.',
    (x) => +(x === 1 || x === 2),
  ],
  [
    'MUX',
    [...ab, 'Sel'],
    ['Y'],
    'Select A when Sel is 0, or B when Sel is 1.',
    'OR together A AND NOT Sel and B AND Sel.',
    (x) => (x >> (x >> 2)) & 1,
  ],
  [
    'HALF',
    ab,
    carry,
    'Add A and B. Sum is the low bit and Cout is the carry.',
    'Use XOR for Sum and AND for Cout.',
    (x) => (x & 1) + (x >> 1),
  ],
  [
    'FULL',
    abc,
    carry,
    'Add A, B and carry-in Cin. Return Sum and carry-out Cout.',
    'Chain two half adders and OR their carries.',
    (x) => (x & 1) + ((x >> 1) & 1) + (x >> 2),
  ],
  [
    'ADD4',
    [...A, ...B],
    [...sum, 'Cout'],
    'Add two 4-bit numbers with a carry output. Bit 0 is least significant.',
    'Start with a half adder, then pass Cout to the next full adder.',
    (x) => (x & 15) + (x >> 4),
  ],
  [
    'ALU',
    [...A, ...B, 'Op0', 'Op1'],
    Q,
    'Set Q by opcode. 0 passes A, 1 passes B, 2 adds, 3 computes XOR. Ignore overflow.',
    'Use two layers of MUX per bit. Op0 selects within each pair.',
    (x) => alu(x & 15, (x >> 4) & 15, x >> 8),
  ],
  [
    'BIT',
    ['D', 'Load'],
    ['Q'],
    'Store D on a tick when Load is 1. Otherwise hold Q. All storage starts at zero.',
    'Feed a MUX into a delay. Select between the delay output and D.',
    null,
    (s, x) => (x & 2 ? x & 1 : s),
  ],
  [
    'REG',
    [...D, 'Load'],
    Q,
    'Load four data bits on a tick if Load is high. Otherwise hold.',
    'Use four BIT chips with the same Load.',
    null,
    (s, x) => (x & 16 ? x & 15 : s),
  ],
  [
    'COUNT',
    ['Enable', 'Reset'],
    Q,
    'Count up on enabled ticks, wrapping at 16. Reset takes priority and clears on tick.',
    'Add constant 1 to a register. Select zero for Reset.',
    null,
    (s, x) => (x & 2 ? 0 : (s + x) & 15),
  ],
  [
    'RAM',
    [...D, 'Addr0', 'Addr1', 'Write'],
    Q,
    'Read one of four 4-bit words immediately. Write D at the selected address on a tick with Write high.',
    'Decode the address to four load lines. Multiplex the register outputs.',
    null,
    (s, x) => {
      let i = (x >> 4) & 3
      return x & 64 ? (s & ~(15 << (i * 4))) | ((x & 15) << (i * 4)) : s
    },
    (s, x) => (s >> (((x >> 4) & 3) * 4)) & 15,
  ],
  [
    'CPU',
    [...D, 'Op0', 'Op1'],
    [...Q, ...bits('PC')],
    'Execute one instruction per tick. 0 jumps to address D. 1 loads D, 2 adds D, 3 XORs D. Show accumulator Q and program counter PC. Increment PC unless jumping.',
    'Feed Q back to ALU input A and D to B. Store the ALU result. Use a second register for PC, selecting D or PC + 1.',
    null,
    cpuStep,
  ],
  [
    'CHAR',
    ['D0', 'D1'],
    bits('C', 8),
    'Decode 0, 1, 2, 3 into ASCII space, A, B, C (32, 65, 66, 67).',
    'Bit 5 means blank. Bit 6 means a letter. Tie unused bits low.',
    ascii,
  ],
  [
    'TEXT',
    ['In0', 'In1', 'Addr0', 'Addr1', 'Write'],
    ['A', 'B', 'C', 'D'].flatMap((x) => bits(x, 8)),
    'Write a symbol on each enabled tick to cell 0–3. Drive four ASCII bytes A–D in reading order. Use CHAR encoding.',
    'Store two bits per cell using BIT, then decode each pair with CHAR.',
    null,
    (s, x) => {
      let i = ((x >> 2) & 3) * 2
      return x & 16 ? (s & ~(3 << i)) | ((x & 3) << i) : s
    },
    (s) => [0, 1, 2, 3].reduce((v, i) => v | (ascii((s >> (i * 2)) & 3) << (i * 8)), 0),
  ],
].map(([name, ins, outs, desc, hint, fn, step, view], i) => ({
  name,
  ins,
  outs,
  desc,
  hint,
  fn,
  step,
  view,
  title: [
    'Join signals',
    'Invert a signal',
    'AND gate',
    'Exclusive OR',
    'Multiplexer',
    'Half adder',
    'Full adder',
    '4-bit adder',
    'Arithmetic logic unit',
    'Memory bit',
    '4-bit register',
    'Counter',
    'Random access memory',
    'Accumulator CPU',
    'ASCII encoder',
    'Text buffer',
  ][i],
}))

// Keep the original array indices stable for saved drafts. Course order is a
// graph, independent of those indices. Pixel patterns are verifier targets.
const symbols = ['D0', 'D1']
const masks = (rows) =>
  rows.map((pattern) => parseInt([...pattern.replaceAll('/', '')].reverse().join(''), 2))
const digits = masks([
  '111/101/101/101/111',
  '010/110/010/010/111',
  '111/001/111/100/111',
  '111/001/111/001/111',
])
const letters = masks([
  '000/000/000/000/000',
  '010/101/111/101/101',
  '110/101/110/101/110',
  '111/100/100/100/111',
])
const lights = bits('P', 15)
const buffer = levels.find((l) => l.name === 'TEXT')
levels.push(
  {
    name: 'BAR',
    title: 'Light bar',
    ins: symbols,
    outs: bits('L', 3),
    panel: [3, 1],
    desc: 'Show the two-bit value as a bar. Light the first 0, 1, 2 or 3 lamps from the left. D0 is the low bit.',
    hint: 'The left lamp shows D0 OR D1. The middle follows D1. The right shows D0 AND D1.',
    fn: (x) => (1 << x) - 1,
  },
  {
    name: 'DEC',
    title: 'Address decoder',
    ins: symbols,
    outs: bits('S', 4),
    desc: 'Light exactly one output. Select S0, S1, S2 or S3 with the two-bit input. D0 is the low bit.',
    hint: 'Make both polarities of D0 and D1. Each AND gate recognizes one pair.',
    fn: (x) => 1 << x,
  },
  {
    name: 'DIGIT',
    title: 'Digit display',
    ins: symbols,
    outs: lights,
    panel: [3, 5],
    desc: 'Build a 3 × 5 display for digits 0–3. Read the lamps from left to right, starting at the top. D0 is the low bit.',
    hint: 'Use DEC to select a digit. For each pixel, combine the digit lines that need it. Isolate branches with diodes before joining them.',
    fn: (x) => digits[x],
  },
  {
    name: 'GLYPH',
    title: 'Letter display',
    ins: symbols,
    outs: lights,
    panel: [3, 5],
    desc: 'Draw a blank, A, B or C from codes 0–3. Wire P0–P14 in row order. D0 is the low bit.',
    hint: 'Use DEC. Some pixels always share a value and can share a wire. For a pixel lit for all three letters, invert S0.',
    fn: (x) => letters[x],
  },
  {
    name: 'SCREEN',
    title: 'Text display',
    ins: buffer.ins,
    outs: ['A', 'B', 'C', 'D'].flatMap((k) => bits(k, 15)),
    panel: [12, 5],
    groupWidth: 3,
    examples: 'GLYPH',
    desc: 'Build a writable four-letter screen. On Write, store In0–1 at Addr0–1 on the tick. Drive 15 pixels per cell, A–D, for blank, A, B or C.',
    hint: 'Connect the low two bits of each TEXT byte to a GLYPH. Line up four GLYPH chips and choose Use chip lamps. Keep the other cells unchanged.',
    step: buffer.step,
    view: (state) =>
      [0, 1, 2, 3].reduce(
        (word, i) => word | (BigInt(letters[(state >> (i * 2)) & 3]) << BigInt(15 * i)),
        0n,
      ),
  },
)

// x and y are diagram coordinates. Edges define both recommendations and
// the relationship between reusable chips and more advanced challenges.
const graph = {
  OR: [2, 0],
  TAP: [2, 1, 'OR'],
  NOR: [0, 2, 'TAP'],
  AND: [1.5, 2, 'TAP'],
  CHAR: [4, 2, 'OR'],
  XOR: [0, 3, 'NOR', 'AND'],
  MUX: [1, 3, 'AND'],
  DEC: [2, 3, 'AND'],
  BAR: [3, 3, 'AND'],
  HALF: [0, 4, 'XOR'],
  BIT: [1, 4, 'MUX'],
  DIGIT: [3, 4, 'DEC'],
  FULL: [0, 5, 'HALF'],
  REG: [1, 5, 'BIT'],
  GLYPH: [3, 5, 'DEC'],
  TEXT: [2, 5, 'CHAR', 'BIT', 'DEC'],
  ADD4: [0, 6, 'FULL'],
  RAM: [1.5, 6, 'REG', 'DEC'],
  SCREEN: [3, 6, 'GLYPH', 'TEXT'],
  ALU: [0, 7, 'ADD4', 'MUX'],
  COUNT: [1, 7, 'ADD4', 'REG'],
  CPU: [0.5, 8, 'ALU', 'COUNT'],
}
for (const [i, l] of projects.entries()) {
  graph[l.name] = [i % 5, 9 + Math.floor(i / 5), ...l.needs]
  levels.push(l)
}
// Appended so the indices of saved drafts stay put. The course graph above
// places it right after OR.
levels.push({
  name: 'TAP',
  title: 'One-way signals',
  ins: ab,
  outs: ['Y', 'Z'],
  desc: 'Turn on Y when either switch is on, and Z only when A is on. A diode passes a signal from its back to its front, never backward.',
  hint: 'Wire A straight across to Z and B across to Y. Then branch down from the A wire into a diode that faces the B wire. Joining the two wires directly would send B to Z as well.',
  fn: (x) => ((x & 1) | (x >> 1)) | ((x & 1) << 1),
})
// The computer comes just before the first program level.
graph.COMPUTER = [graph.ECHO[0] - 0.5, graph.ECHO[1], 'CPU', 'CONTROL', 'EDITOR', 'BANK']
levels.push(computerLevel)
// Build any component: each sandbox design names its own inputs and
// outputs, and there are no tests.
graph.SANDBOX = [0, Math.max(...Object.values(graph).map((g) => g[1])) + 1]
levels.push({
  name: 'SANDBOX',
  title: 'Sandbox',
  sandbox: true,
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Build any component you like. Name its inputs and outputs below. There are no tests: drag a design to the parts sidebar on the levels screen to use it as a chip.',
  hint: 'A design with no Delay parts and at most ten inputs runs as a lookup table wherever you place it.',
})
levels.forEach((level, index) => {
  const [x, y, ...needs] = graph[level.name]
  Object.assign(level, { index, x, y, needs })
})
export const byName = Object.fromEntries(levels.map((l) => [l.name, l]))
byName.COUNT.start = counterStart
export const courseOrder = [...levels].sort((a, b) => a.y - b.y || a.x - b.x)
export const missing = (l, wins) => l.needs.filter((name) => !wins[name])
export const ready = (wins, from) =>
  courseOrder
    .filter((l) => !l.sandbox && !wins[l.name] && !missing(l, wins).length)
    .sort((a, b) => Number(b.needs.includes(from)) - Number(a.needs.includes(from)))
