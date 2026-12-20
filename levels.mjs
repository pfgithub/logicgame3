// The course. Each level has a permanent id, which saves use and which never
// changes or comes back for a different level; its name, title, place on the
// map and everything else may change freely. needs lists the levels it
// builds on, by id, and parts the basic parts it adds to those.
import { point } from './grid.mjs'
import { alu, decode, controls, cpuStart, cpuOut, cpuNext, machineStart, machineStep, machineView, hexValue } from './computer.mjs'

const bits = (x, n) => Array.from({ length: n }, (_, i) => x + i)
const A4 = bits('A', 4),
  B4 = bits('B', 4),
  A8 = bits('A', 8),
  B8 = bits('B', 8),
  D8 = bits('D', 8),
  Q8 = bits('Q', 8),
  C7 = bits('C', 7),
  K7 = bits('Key', 7),
  P35 = bits('P', 35)

// Pseudo-random test vectors of n bits, with every value first when there
// are few enough.
function random(n, count = 4096, seed = 99) {
  const list = []
  if (n <= 12) for (let i = 0; i < 2 ** n; i++) list.push(i)
  while (list.length < count) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    let x = seed
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    x = n > 16 ? ((x >>> 16) | ((seed >>> 16) << 16)) >>> 0 : x >>> 16
    list.push(n >= 32 ? x : x % 2 ** n)
  }
  return list
}
const rng = (seed) => (n) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 8) % n

// Glyphs. Digits 0–3 on 3 × 5 lamps, and the font: 5 × 7 lamps for each
// character from space to '_', one byte a column with the top row in bit 0.
const masks = (rows) => rows.map((p) => parseInt([...p.replaceAll('/', '')].reverse().join(''), 2))
const digits = masks(['111/101/101/101/111', '010/110/010/010/111', '111/001/111/100/111', '111/001/111/001/111'])
const columns = [
  '00 00 00 00 00', '00 00 5F 00 00', '00 07 00 07 00', '14 7F 14 7F 14', // space ! " #
  '24 2A 7F 2A 12', '23 13 08 64 62', '36 49 55 22 50', '00 05 03 00 00', // $ % & '
  '00 1C 22 41 00', '00 41 22 1C 00', '08 2A 1C 2A 08', '08 08 3E 08 08', // ( ) * +
  '00 50 30 00 00', '08 08 08 08 08', '00 60 60 00 00', '20 10 08 04 02', // , - . /
  '3E 51 49 45 3E', '00 42 7F 40 00', '42 61 51 49 46', '21 41 45 4B 31', // 0 1 2 3
  '18 14 12 7F 10', '27 45 45 45 39', '3C 4A 49 49 30', '01 71 09 05 03', // 4 5 6 7
  '36 49 49 49 36', '06 49 49 29 1E', '00 36 36 00 00', '00 56 36 00 00', // 8 9 : ;
  '08 14 22 41 00', '14 14 14 14 14', '00 41 22 14 08', '02 01 51 09 06', // < = > ?
  '32 49 79 41 3E', '7E 11 11 11 7E', '7F 49 49 49 36', '3E 41 41 41 22', // @ A B C
  '7F 41 41 22 1C', '7F 49 49 49 41', '7F 09 09 01 01', '3E 41 41 51 32', // D E F G
  '7F 08 08 08 7F', '00 41 7F 41 00', '20 40 41 3F 01', '7F 08 14 22 41', // H I J K
  '7F 40 40 40 40', '7F 02 04 02 7F', '7F 04 08 10 7F', '3E 41 41 41 3E', // L M N O
  '7F 09 09 09 06', '3E 41 51 21 5E', '7F 09 19 29 46', '46 49 49 49 31', // P Q R S
  '01 01 7F 01 01', '3F 40 40 40 3F', '1F 20 40 20 1F', '7F 20 18 20 7F', // T U V W
  '63 14 08 14 63', '03 04 78 04 03', '61 51 49 45 43', '00 7F 41 41 00', // X Y Z [
  '02 04 08 10 20', '00 41 41 7F 00', '04 02 01 02 04', '40 40 40 40 40', // \ ] ^ _
]
export const font = columns.map((g) => {
  let p = 0
  g.split(' ').forEach((hex, c) => {
    const col = parseInt(hex, 16)
    for (let r = 0; r < 7; r++) if ((col >> r) & 1) p += 2 ** (r * 5 + c)
  })
  return p
})
// The lamps for a character: blank below space, and lower case as upper.
export function glyph(c) {
  if (c < 32) return 0
  return font[(c >= 96 ? c - 32 : c) - 32]
}

// The terminal: 32 columns by 8 rows. Printable characters go at the cursor
// and move it on, Backspace moves back and blanks that cell, Newline goes to
// the start of the next row, and the cursor wraps from the end to the start.
export function cursor(pos, c, write, clear) {
  const back = c === 8,
    printable = c >= 32 && c < 127
  const at = back ? (pos - 1) & 255 : pos,
    w = back ? 32 : c,
    put = +(write && !clear && (printable || (back && pos > 0)))
  let next = pos
  if (clear) next = 0
  else if (write && printable) next = (pos + 1) & 255
  else if (write && back && pos > 0) next = pos - 1
  else if (write && c === 10) next = ((pos | 31) + 1) & 255
  return { at, w, put, next }
}

const at = (x, y) => [x, y]
const L = []
const level = (o) => (L.push(o), o)

// ── Wires and gates ──────────────────────────────────────────────────────
level({
  id: 'or',
  name: 'OR',
  title: 'Join signals',
  at: at(2, 0),
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Turn on Y when either switch is on. Press W for the Wire tool and draw from B up to the blue wire to join them.',
  hint: 'A is already wired to Y. Draw a wire out of B and end it on the side of that wire: it joins there, making a T. Wires that meet this way carry the signal of either.',
  fn: (x) => +(x !== 0),
  layout(d) {
    d.ports = { A: point(-5, -2), Y: point(5, -2), B: point(0, 2) }
    for (let x = -4; x <= 4; x++) d.tiles.setAt(x, -2, 5)
  },
})
level({
  id: 'not',
  name: 'NOT',
  title: 'Invert a signal',
  at: at(1.5, 1),
  needs: ['or'],
  parts: ['NOT'],
  ins: ['A'],
  outs: ['Y'],
  desc: 'Turn on Y when A is off. A NOT gate flips its input: its back is the input, its front the output.',
  hint: 'Place a NOT from the parts list between A and Y, and wire A into its back and its front into Y. R turns a part before you place it.',
  fn: (x) => x ^ 1,
})
level({
  id: 'oneway',
  name: 'TAP',
  title: 'One-way signals',
  at: at(3, 1),
  needs: ['or'],
  parts: ['DIODE'],
  ins: ['A', 'B'],
  outs: ['Y', 'Z'],
  desc: 'Turn on Y when either switch is on, and Z only when A is on. A diode passes a signal from its back to its front, never backward.',
  hint: 'Wire A straight across to Z and B across to Y. Then branch down from the A wire into a diode that faces the B wire. Joining the two wires directly would send B to Z as well.',
  fn: (x) => (x & 1) | (x >> 1) | ((x & 1) << 1),
  layout(d) {
    d.ports = { A: point(-4, -2), Z: point(4, -2), B: point(-4, 2), Y: point(4, 2) }
  },
})
level({
  id: 'nor',
  name: 'NOR',
  title: 'Neither',
  at: at(1, 2),
  needs: ['not'],
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Turn on Y only when both switches are off.',
  hint: 'Join both switches into the back of one NOT, and its front into Y.',
  fn: (x) => +(x === 0),
})
level({
  id: 'delay',
  name: 'DELAY',
  title: 'Delay line',
  at: at(2.5, 2),
  needs: ['not'],
  parts: ['DELAY'],
  ins: ['A'],
  outs: ['Y'],
  desc: 'Show on Y what A was one tick ago. A Delay part holds its input until the next tick of the clock. Everything starts off.',
  hint: 'Wire A into the back of a Delay and its front into Y. Press Space to tick the clock.',
  step: (s, x) => x & 1,
})
level({
  id: 'and',
  name: 'AND',
  title: 'Both',
  at: at(1, 3),
  needs: ['nor'],
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Turn on Y only when both inputs are on.',
  hint: 'Flip each input with a NOT. Join those, so the join is on when either input is off, and flip the result.',
  fn: (x) => +(x === 3),
})
level({
  id: 'blink',
  name: 'BLINK',
  title: 'Blinker',
  at: at(2.5, 3),
  needs: ['delay'],
  ins: [],
  outs: ['Y'],
  desc: 'With no inputs at all, turn Y on and off on alternate ticks: off, on, off, on…',
  hint: 'A loop of wires needs a Delay in it. Feed a Delay its own output through a NOT.',
  step: (s) => s ^ 1,
})
level({
  id: 'xor',
  name: 'XOR',
  title: 'One or the other',
  at: at(0, 4),
  needs: ['and'],
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Turn on Y when exactly one input is on. Your solved levels are chips now: find AND and NOR in the parts list. Here wires have to cross: draw straight over another wire and it crosses on a bridge without joining.',
  hint: 'Y is on when A or B is on, but not both: NOR together the AND of the inputs and the NOR of the inputs.',
  fn: (x) => +(x === 1 || x === 2),
})
level({
  id: 'mux',
  name: 'MUX',
  title: 'Selector',
  at: at(1.5, 4),
  needs: ['and'],
  ins: ['A', 'B', 'Sel'],
  outs: ['Y'],
  desc: 'Pass A to Y when Sel is off, and B when Sel is on.',
  hint: 'AND A with NOT Sel, AND B with Sel, and join the two.',
  fn: (x) => (x >> (x >> 2)) & 1,
})
level({
  id: 'dec2',
  name: 'DEC2',
  title: 'Decoder',
  at: at(3, 4),
  needs: ['and'],
  ins: ['D0', 'D1'],
  outs: bits('S', 4),
  desc: 'Turn on exactly one output: S0, S1, S2 or S3 for the two-bit number on D0 and D1. D0 is the low bit.',
  hint: 'Make each input and its inverse. Each output is the AND of one of each.',
  fn: (x) => 1 << x,
})
level({
  id: 'toggle',
  name: 'TOGGLE',
  title: 'Toggle',
  at: at(2, 5),
  needs: ['xor', 'delay'],
  ins: ['T'],
  outs: ['Q'],
  desc: 'Flip Q on every tick that T is on; otherwise keep it.',
  hint: 'XOR the stored value with T and store the result.',
  step: (s, x) => s ^ (x & 1),
})

// ── Arithmetic ───────────────────────────────────────────────────────────
level({
  id: 'half',
  name: 'HALF',
  title: 'Half adder',
  at: at(0, 5),
  needs: ['xor'],
  ins: ['A', 'B'],
  outs: ['Sum', 'Cout'],
  desc: 'Add A and B. Sum is the low bit and Cout the carry.',
  hint: 'Sum is A XOR B; Cout is A AND B.',
  fn: (x) => (x & 1) + (x >> 1),
})
level({
  id: 'full',
  name: 'FULL',
  title: 'Full adder',
  at: at(0, 6),
  needs: ['half'],
  ins: ['A', 'B', 'Cin'],
  outs: ['Sum', 'Cout'],
  desc: 'Add A, B and the carry in, Cin. Cin is on top and Cout at the bottom, so copies stack into a column.',
  hint: 'Add A and B with one half adder, add Cin to their sum with another, and join the two carries.',
  fn: (x) => (x & 1) + ((x >> 1) & 1) + (x >> 2),
  layout(d) {
    d.ports = { A: point(-5, -2), B: point(-5, 2), Cin: point(0, -5), Sum: point(5, 0), Cout: point(0, 5) }
  },
})
level({
  id: 'add4',
  name: 'ADD4',
  title: '4-bit adder',
  at: at(0, 7),
  needs: ['full'],
  ins: [...A4, ...B4, 'Cin'],
  outs: [...bits('S', 4), 'Cout'],
  desc: 'Add two 4-bit numbers and a carry in. Bit 0 is the lowest. This is the first level with buses: press 4 in the Wire tool to draw four wires at once, and drag across the end of a bundle to turn it.',
  hint: 'Stack four full adders so each Cout feeds the next Cin.',
  fn: (x) => (x & 15) + ((x >> 4) & 15) + (x >> 8),
})
level({
  id: 'add8',
  name: 'ADD8',
  title: '8-bit adder',
  at: at(0, 8),
  needs: ['add4'],
  ins: [...A8, ...B8, 'Cin'],
  outs: [...bits('S', 8), 'Cout'],
  desc: 'Add two bytes and a carry in.',
  hint: 'Chain two 4-bit adders.',
  fn: (x) => (x & 255) + ((x >> 8) & 255) + (x >>> 16),
  vectors: () => random(17),
})
level({
  id: 'addsub',
  name: 'ADDSUB',
  title: 'Add or subtract',
  at: at(0, 9),
  needs: ['add8'],
  ins: [...A8, ...B8, 'Sub'],
  outs: [...bits('S', 8), 'C'],
  desc: 'With Sub off, S is A + B and C the carry. With Sub on, S is A − B, wrapping below zero, and C is on when A ≥ B.',
  hint: 'A − B is A + NOT B + 1. Flip each bit of B with an XOR controlled by Sub, and feed Sub in as the carry.',
  fn(x) {
    const a = x & 255,
      b = (x >> 8) & 255
    return x >>> 16 ? ((a - b) & 255) | ((a >= b) << 8) : a + b
  },
  vectors: () => random(17),
})
level({
  id: 'cmp',
  name: 'CMP',
  title: 'Compare',
  at: at(1, 10),
  needs: ['addsub'],
  ins: [...A8, ...B8],
  outs: ['Eq', 'Gt'],
  desc: 'Eq is on when A equals B, and Gt when A is greater than B.',
  hint: 'Subtract: the carry says A ≥ B, and an all-zero difference says A = B.',
  fn: (x) => +((x & 255) === x >> 8) | (+((x & 255) > x >> 8) << 1),
  vectors: () => random(16).map((x, i) => (i % 3 ? x : (x & 255) | ((x & 255) << 8))),
})

// ── Selection ────────────────────────────────────────────────────────────
level({
  id: 'demux',
  name: 'DEMUX',
  title: 'Splitter',
  at: at(1, 5),
  needs: ['mux'],
  ins: ['D', 'Sel'],
  outs: ['Y0', 'Y1'],
  desc: 'Send D to Y0 when Sel is off and to Y1 when it is on. The other output stays off.',
  hint: 'Each output is D AND one polarity of Sel.',
  fn: (x) => (x & 1) << (x >> 1),
})
level({
  id: 'mux8',
  name: 'MUX8',
  title: 'Bus selector',
  at: at(1, 6),
  needs: ['mux'],
  ins: [...A8, ...B8, 'Sel'],
  outs: bits('Y', 8),
  desc: 'Pass the byte on A when Sel is off, and the byte on B when it is on. Press 8 in the Wire tool to draw eight wires at once.',
  hint: 'Eight selectors sharing one Sel. Lay them out so they tile, and draw the buses in one stroke each.',
  fn: (x) => (x >>> 16 ? x >> 8 : x) & 255,
  vectors: () => random(17),
})
level({
  id: 'dec4',
  name: 'DEC4',
  title: '4-to-16 decoder',
  at: at(3, 5),
  needs: ['dec2'],
  ins: bits('D', 4),
  outs: bits('S', 16),
  desc: 'Turn on exactly one of sixteen outputs, chosen by the 4-bit number on D0–D3.',
  hint: 'Decode each half with a 2-to-4 decoder and AND every pair.',
  fn: (x) => 1 << x,
})
level({
  id: 'dec8',
  name: 'DEC8',
  title: '8-to-256 decoder',
  at: at(3, 6),
  needs: ['dec4'],
  ins: bits('D', 8),
  outs: bits('S', 256),
  desc: 'Turn on exactly one of 256 outputs, chosen by the byte on D0–D7. Build one row that tiles and repeat it.',
  hint: 'Decode each half with a 4-to-16 decoder and AND every pair, sixteen by sixteen.',
  fn: (x) => 1n << BigInt(x),
})

// ── Memory ───────────────────────────────────────────────────────────────
level({
  id: 'bit',
  name: 'BIT',
  title: 'Memory bit',
  at: at(2, 6),
  needs: ['mux', 'delay'],
  ins: ['D', 'Load'],
  outs: ['Q'],
  desc: 'Store D on a tick when Load is on; otherwise keep Q.',
  hint: 'Feed a Delay through a selector that picks between its own output and D.',
  step: (s, x) => (x & 2 ? x & 1 : s),
})
level({
  id: 'reg8',
  name: 'REG8',
  title: 'Register',
  at: at(2.5, 7),
  needs: ['bit'],
  ins: [...D8, 'Load'],
  outs: Q8,
  desc: 'Store a byte on a tick when Load is on; otherwise keep it.',
  hint: 'Eight memory bits sharing one Load.',
  step: (s, x) => (x & 256 ? x & 255 : s),
  vectors: () => random(9, 2048),
})
level({
  id: 'count',
  name: 'COUNT',
  title: 'Counter',
  at: at(1.5, 9),
  needs: ['reg8', 'add8'],
  parts: ['0', '1'],
  ins: [...D8, 'Load', 'Inc'],
  outs: Q8,
  desc: 'On each tick, load D when Load is on, or else add 1 when Inc is on, wrapping from 255 to 0. Low and High parts are fixed signals for inputs you do not need.',
  hint: 'An 8-bit adder with Inc as its carry in and Low on B adds one; select D or the sum into a register.',
  step: (s, x) => (x & 256 ? x & 255 : (s + ((x >> 9) & 1)) & 255),
  vectors: () => random(10, 2048).map((x, i) => (i % 5 ? x & ~256 : x)),
})
level({
  id: 'ram16',
  name: 'RAM16',
  title: '16-byte memory',
  at: at(2.5, 8),
  needs: ['reg8', 'dec4', 'mux8'],
  ins: [...D8, ...bits('A', 4), 'Write'],
  outs: Q8,
  desc: 'Q shows the byte at address A0–A3 straight away. On a tick with Write on, store D at that address. Everything starts at zero.',
  hint: 'Sixteen registers. Decode the address and AND it with Write for each Load, and select the output with a tree of bus selectors.',
  step(s, x) {
    s = s || new Uint8Array(16)
    if (x & 4096) (s = s.slice())[(x >> 8) & 15] = x & 255
    return s
  },
  view: (s, x) => (s ? s[(x >> 8) & 15] : 0),
  vectors: () => random(13, 4096),
})
level({
  id: 'ram',
  name: 'RAM',
  title: '256-byte memory',
  at: at(2.5, 9),
  needs: ['ram16'],
  ins: [...D8, ...A8, 'Write'],
  outs: Q8,
  desc: 'Q shows the byte at address A0–A7 straight away. On a tick with Write on, store D there. Everything starts at zero. This is your computer’s memory: build a block that tiles.',
  hint: 'Sixteen 16-byte memories, the high four address bits choosing one for Write and for the output.',
  step(s, x) {
    s = s || new Uint8Array(256)
    if (x & 65536) (s = s.slice())[(x >> 8) & 255] = x & 255
    return s
  },
  view: (s, x) => (s ? s[(x >> 8) & 255] : 0),
  vectors() {
    const r = rng(7)
    // Mostly a few addresses, so reads find what was written.
    return Array.from({ length: 6144 }, () => r(256) | ((r(4) ? r(24) : r(256)) << 8) | (r(2) << 16))
  },
})

// ── Text ─────────────────────────────────────────────────────────────────
level({
  id: 'bar',
  name: 'BAR',
  title: 'Light bar',
  at: at(4, 5),
  needs: ['dec2'],
  parts: ['LAMP'],
  ins: ['D0', 'D1'],
  outs: bits('L', 3),
  panel: [3, 1],
  desc: 'Show the two-bit value as a bar: light the first 0, 1, 2 or 3 lamps from the left. D0 is the low bit.',
  hint: 'The left lamp is D0 OR D1, the middle follows D1, and the right is D0 AND D1.',
  fn: (x) => (1 << x) - 1,
})
level({
  id: 'digit',
  name: 'DIGIT',
  title: 'Digit display',
  at: at(4, 6),
  needs: ['bar'],
  ins: ['D0', 'D1'],
  outs: bits('P', 15),
  panel: [3, 5],
  desc: 'Show the digits 0–3 on a 3 × 5 grid of lamps. Lamps read left to right from the top.',
  hint: 'Decode the digit, then light each lamp from the digits that need it. Diodes keep joined branches apart.',
  fn: (x) => digits[x],
})
level({
  id: 'font',
  name: 'FONT',
  title: 'Font',
  at: at(4, 7),
  needs: ['digit', 'dec8'],
  ins: C7,
  outs: P35,
  panel: [5, 7],
  desc: 'Draw any ASCII character from space to "_" on 5 × 7 lamps, lower case as upper case and anything below space blank. A few characters are shown under Target, and the timeline shows the rest.',
  hint: 'Decode the character and join, for each lamp, the characters that light it. A grid that tiles keeps this manageable.',
  fn: (x) => BigInt(glyph(x)),
})
level({
  id: 'hexkey',
  name: 'HEXKEY',
  title: 'Hex digits',
  at: at(5, 6),
  needs: ['dec4'],
  ins: K7,
  outs: [...bits('V', 4), 'Hex'],
  desc: 'Read an ASCII key. For "0"–"9" and "A"–"F", turn on Hex and show the digit’s value on V0–V3. For any other key, all outputs are off.',
  hint: 'The digits are 0x30–0x39 and the letters 0x41–0x46. Check the high bits, then the low ones; letters add 9.',
  fn(x) {
    const v = hexValue(x)
    return v < 0 ? 0 : v | 16
  },
})
level({
  id: 'keys',
  name: 'KEYS',
  title: 'Key latch',
  at: at(5, 8),
  needs: ['reg8'],
  ins: [...K7, 'Press', 'Take'],
  outs: [...C7, 'Ready'],
  desc: 'A key arrives on Key0–6 for one tick with Press on. Keep its code on C0–6 and turn on Ready, until a tick with Take on clears Ready. A new key replaces the old one.',
  hint: 'A 7-bit register loaded by Press, and a memory bit set by Press and cleared by Take.',
  step(s, x) {
    if (x & 128) return (x & 127) | 128
    return x & 256 ? s & 127 : s
  },
})
level({
  id: 'cell',
  name: 'CELL',
  title: 'Character cell',
  at: at(4, 8),
  needs: ['font', 'reg8'],
  ins: [...C7, 'Sel', 'Write', 'Clear'],
  outs: P35,
  panel: [5, 7],
  desc: 'Store a character when Sel and Write are both on, blank it when Clear is on, and show it in the font. One cell of a screen.',
  hint: 'A 7-bit register in front of your FONT. Clear loads zero.',
  step: (s, x) => (x & 512 ? 0 : (x & 384) === 384 ? x & 127 : s),
  view: (s) => BigInt(glyph(s)),
  vectors: () => random(10, 2048).map((x, i) => (i % 9 ? x & ~512 : x)),
})
level({
  id: 'cursor',
  name: 'CURSOR',
  title: 'Cursor',
  at: at(5, 10),
  needs: ['count'],
  ins: [...C7, 'Write', 'Clear'],
  outs: [...bits('Pos', 8), ...bits('W', 7), 'Put'],
  desc: 'Run the cursor of a 32 × 8 terminal. On a tick with Write on: a printable character (space to "~") is put at the cursor, which moves on; Backspace (8) moves back one and blanks that cell, unless the cursor is at 0; Newline (10) moves to the start of the next row; other characters do nothing. Clear sends the cursor to 0 and writes nothing. Pos and W say which cell to write and what: the cursor and the character, or for Backspace one cell back and a space. Put is on when a cell is written. The cursor wraps from 255 to 0.',
  hint: 'Keep the cursor in a counter. Newline sets the low five bits and adds one.',
  step: (s, x) => cursor(s, x & 127, (x >> 7) & 1, (x >> 8) & 1).next,
  view(s, x) {
    const c = cursor(s, x & 127, (x >> 7) & 1, (x >> 8) & 1)
    return c.at | (c.w << 8) | (c.put << 15)
  },
  vectors() {
    const r = rng(3)
    return Array.from({ length: 4096 }, () => {
      const k = r(10)
      const c = k < 1 ? 8 : k < 2 ? 10 : k < 3 ? r(128) : 32 + r(95)
      return c | (r(4) ? 128 : 0) | (r(300) ? 0 : 256)
    })
  },
})
level({
  id: 'screen',
  name: 'SCREEN',
  title: 'Terminal',
  at: at(4.5, 11),
  needs: ['cell', 'cursor', 'dec8'],
  ins: [...C7, 'Write', 'Clear'],
  outs: bits('P', 32 * 8 * 35),
  panel: [32 * 5, 8 * 7],
  groupWidth: 5,
  groupHeight: 7,
  desc: 'A terminal: 32 × 8 character cells that show what is written to them, run by your cursor. Clear also blanks every cell.',
  hint: 'Tile 256 character cells, select one with a decoder on Pos, and write W there when Put is on.',
  step(s, x) {
    const t = s || { pos: 0, cells: new Uint8Array(256) }
    const c = cursor(t.pos, x & 127, (x >> 7) & 1, (x >> 8) & 1)
    let cells = t.cells
    if ((x >> 8) & 1) cells = new Uint8Array(256)
    else if (c.put) (cells = cells.slice())[c.at] = c.w
    return { pos: c.next, cells }
  },
  view(s) {
    let v = 0n
    if (s) for (let i = 255; i >= 0; i--) v = (v << 35n) | BigInt(glyph(s.cells[i]))
    return v
  },
  vectors() {
    const r = rng(5)
    return Array.from({ length: 1024 }, () => {
      const k = r(12)
      const c = k < 1 ? 8 : k < 2 ? 10 : 32 + r(95)
      return c | (r(3) ? 128 : 0) | (r(400) ? 0 : 256)
    })
  },
})

// ── The computer ─────────────────────────────────────────────────────────
level({
  id: 'alu',
  name: 'ALU',
  title: 'Arithmetic logic unit',
  at: at(0, 10),
  needs: ['addsub', 'mux8'],
  ins: [...A8, ...B8, ...bits('F', 3)],
  outs: [...bits('Y', 8), 'C', 'Z'],
  desc: 'Compute Y from A and B by the function F: 0 A + B, 1 A − B, 2 A AND B, 3 A OR B, 4 A XOR B, 5 A shifted right one bit, 6 B, 7 A. C is the carry for add, on when A ≥ B for subtract, the bit shifted out for the shift, and off otherwise. Z is on when Y is zero.',
  hint: 'Compute every function side by side and select one with a tree of bus selectors.',
  fn(x) {
    const r = alu(x & 255, (x >> 8) & 255, x >>> 16)
    return r.y | (r.c << 8) | (r.z << 9)
  },
  vectors: () => random(19, 8192),
})
level({
  id: 'decode',
  name: 'DECODE',
  title: 'Instruction decoder',
  at: at(3, 10),
  needs: ['dec4'],
  ins: bits('Op', 4),
  outs: controls,
  desc: 'Turn a 4-bit operation into the CPU’s control lines. The table lists each operation’s lines; Alu0–2 is the ALU function. Opcodes: 0 HLT, 1 LDA, 2 LSR, 3 JZE, 4 ADI, 5 JPC, 6 JMP, 7 OUT, 8 LDX, 9 ADD, 10 ORI, 11 EOR, 12 ANA, 13 SUB, 14 STA, 15 GET.',
  hint: 'Decode the operation into sixteen lines and join, for each control line, the operations that need it.',
  fn: decode,
})
const cpuPins = { ins: [...bits('Mem', 8), ...K7, 'Ready', 'Reset'], outs: [...bits('Addr', 8), ...bits('Data', 8), 'Store', 'Take', 'Print', 'Wait', 'Halt'] }
level({
  id: 'cpu',
  name: 'CPU',
  title: 'Processor',
  at: at(1.5, 11),
  needs: ['alu', 'count', 'decode'],
  ...cpuPins,
  desc: `An 8-bit processor with registers A and X, flags C and Z, and memory outside it on Addr and Mem. An instruction is two bytes: an opcode, then an argument. Each takes three ticks: read the opcode at the program counter, read the argument after it, execute. In the opcode, bits 0–3 are the operation, bit 4 makes the argument the value itself (#), and bit 5 adds X to it (,X). The address is the argument, plus X with bit 5. The value is the address with bit 4, or else the byte memory returns for it.
HLT stops. LDA, ADD, SUB, ANA, ORI and EOR load A with the value, or A combined with it; LDX loads X, and ADI adds the value to X. LSR shifts A right. GET waits until Ready, then loads A with the key and turns on Take. OUT turns on Print, showing A on Data. STA turns on Store, writing A at the address. JMP jumps to the address, JZE if Z, JPC if C. Z follows every value loaded into A or X; C follows ADD, SUB, ADI and LSR as in the ALU.
Addr shows the program counter while fetching and the address while executing. Wait is on while GET waits and Halt while HLT runs. Reset sends the program counter to 0 and the next tick to a fetch, and turns off Store, Take and Print.`,
  hint: 'Keep the program counter in a counter, and the opcode, the argument, A and X in registers, with two Delays counting the phase. Your decoder drives the ALU and the loads. Feed A or X into the ALU’s A, and the value or the key into B.',
  step(s, x) {
    const st = s || cpuStart(),
      mem = x & 255
    return cpuNext(st, mem, (x >> 8) & 127, (x >> 15) & 1, (x >> 16) & 1)
  },
  view(s, x) {
    const o = cpuOut(s || cpuStart(), (x >> 15) & 1, (x >> 16) & 1)
    return o.addr | (o.data << 8) | (o.store << 16) | (o.take << 17) | (o.print << 18) | (o.wait << 19) | (o.halt << 20)
  },
  vectors() {
    const r = rng(11)
    return Array.from({ length: 8192 }, (_, i) => r(256) | (r(128) << 8) | (r(3) ? 1 << 15 : 0) | (i % 200 === 0 || !r(150) ? 1 << 16 : 0))
  },
})
level({
  id: 'computer',
  name: 'COMPUTER',
  title: 'Computer',
  at: at(2, 12),
  needs: ['cpu', 'ram', 'keys'],
  ins: [...K7, 'Press', 'Reset', ...bits('LA', 8), ...bits('LD', 8), 'LW'],
  outs: [...C7, 'Print', 'Wait', 'Halt'],
  desc: 'Join the processor to 256 bytes of memory and a key latch. Keys arrive on Key0–6 with Press. C0–6 shows A, for Print. While Reset is on, memory takes its address and data from LA and LD instead, writing on LW, so a loader can fill it.',
  hint: 'Select the memory’s address, data and write between the CPU and the LA, LD and LW pins with Reset.',
  step(m, x) {
    m = m || machineStart()
    const key = x & 127,
      press = (x >> 7) & 1,
      reset = (x >> 8) & 1,
      o = cpuOut(m.cpu, m.ready, reset),
      la = (x >> 9) & 255
    const n = { ...m, cpu: cpuNext(m.cpu, m.ram[reset ? la : o.addr], m.code, m.ready, reset) }
    if (reset ? (x >> 25) & 1 : o.store) (n.ram = m.ram.slice())[reset ? la : o.addr] = reset ? (x >> 17) & 255 : o.data
    if (press) Object.assign(n, { code: key, ready: 1 })
    else if (o.take) n.ready = 0
    return n
  },
  view(m, x) {
    const o = cpuOut((m || machineStart()).cpu, m?.ready ?? 0, (x >> 8) & 1)
    return (o.data & 127) | (o.print << 7) | (o.wait << 8) | (o.halt << 9)
  },
  vectors() {
    const r = rng(13),
      list = []
    while (list.length < 8192) {
      // Load random bytes, then run them with random keys.
      for (let i = r(60); i--; ) list.push(256 | (r(256) << 9) | (r(256) << 17) | (r(4) ? 1 << 25 : 0))
      for (let i = 20 + r(300); i--; ) list.push(r(8) ? 0 : 128 | r(128))
    }
    return list
  },
})
const machinePins = { ins: [...K7, 'Press', 'Run'], outs: [...bits('Char', 7), 'Print', 'Wait', 'Halt'] }
level({
  id: 'machine',
  name: 'MACHINE',
  title: 'Front panel',
  at: at(2.5, 13),
  needs: ['computer', 'hexkey'],
  ...machinePins,
  desc: 'Add a hex loader, so a program can be typed in. While Run is off, the computer is held at address 0 and each key goes to the loader, which prints it: "@" followed by two hex digits sets the loader’s address, and every other pair of hex digits writes a byte there and moves on. Any other key cancels a half-typed byte. While Run is on, the computer runs, and keys go to it. Char0–6 and Print show what is printed: by the loader while Run is off, by the computer while it is on.',
  hint: 'The loader needs an address counter, the first digit of a byte, and two memory bits: one for "half a byte typed" and one for "@ typed". Your HEXKEY reads the digits.',
  step: (m, x) => machineStep({ ...(m || machineStart()), ram: (m || machineStart()).ram.slice() }, x),
  view: (m, x) => machineView(m || machineStart(), x),
  vectors() {
    const r = rng(17),
      list = [],
      hex = '0123456789ABCDEF',
      key = (c) => 128 | c.charCodeAt(0)
    while (list.length < 8192) {
      for (let i = r(40); i--; ) {
        const k = r(20)
        const c = k < 1 ? '@' : k < 2 ? ' ' : k < 3 ? 'Z' : hex[r(16)]
        list.push(key(c), 0)
      }
      for (let i = 20 + r(400); i--; ) list.push(256 | (r(10) ? 0 : 128 | r(128)))
    }
    return list
  },
})

// ── Programs ─────────────────────────────────────────────────────────────
// Typed into your machine with its loader, or later with your assembler.
// Each test types its keys and checks what the program prints.
const program = (o) => level({ ...machinePins, ...o, program: { limit: 100000, ...o.program } })
program({
  id: 'hello',
  name: 'HELLO',
  title: 'Hello, world',
  at: at(1.5, 14),
  needs: ['machine'],
  desc: 'Write your first program: print HELLO, WORLD! and halt. Type it into your machine’s memory in hex with Run off, then turn Run on. Turn on Type under Printed to send your keys to Key0–6 and Press; Printed shows the text, or wire Char0–6 and Print to a terminal.',
  hint: 'Store the text after the code, and print it with LDA text,X / OUT / ADI #01 in a loop, ending at a 0 byte: LDA sets Z.',
  program: { cases: [{ text: 'HELLO, WORLD!' }] },
})
program({
  id: 'echo',
  name: 'ECHO',
  title: 'Echo',
  at: at(1.5, 15),
  needs: ['hello'],
  desc: 'Print every key typed, forever.',
  hint: 'GET, OUT, JMP back. Three instructions.',
  program: { cases: [{ keys: 'RELAY', text: 'RELAY' }, { keys: 'A1 B2\nC3', text: 'A1 B2\nC3' }, { keys: '', text: '' }] },
})
program({
  id: 'hexbin',
  name: 'HEXBIN',
  title: 'Hex to binary',
  at: at(1.5, 16),
  needs: ['echo'],
  desc: 'Read two hex digits at a time, printing each as it is typed. After the second, print "=", the byte in binary with the high bit first, and a newline. 2A gives 2A=00101010.',
  hint: 'A digit’s value is its code minus 0x30, minus 7 more for a letter. Shift the high digit left four times by adding A to itself, and print the bits by adding A to itself again: the carry is the bit that falls off the top.',
  program: {
    cases: [
      { keys: '2A', text: '2A=00101010\n' },
      { keys: '00FF7E', text: '00=00000000\nFF=11111111\n7E=01111110\n' },
      { keys: '8', text: '8' },
    ],
  },
})
const asmCase = (src, run, out) => ({ keys: src + '\n' + run, text: src + '\n' + out })
program({
  id: 'asm',
  name: 'ASM',
  title: 'Assembler',
  at: at(1.5, 17),
  needs: ['hexbin'],
  desc: `Write an assembler, so you can stop typing hex. It reads one instruction a line, printing each key as it is typed: a mnemonic, and unless the line ends there, a space and an argument: "#" for a value, two hex digits, and ",X" to add X. It writes each instruction’s two bytes, from address 0 on. An empty line runs the program it wrote, from 0.
The opcode comes from the mnemonic’s letters: the first XOR the last, low four bits, XOR 12. Add 0x10 for "#" and 0x20 for ",X". An instruction with no argument has argument 0.
Each test starts from your machine as saved and runs it from address 0, so put the assembler where it will not overwrite itself, and a jump to it at 0, which the first instruction it writes replaces.`,
  hint: 'Keep the address to write at in X, and store with STA 00,X and STA 01,X. There is room for the assembler in 80–FF if it is careful; the next levels run where it writes, from 0.',
  program: {
    cases: [
      asmCase('LDA #48\nOUT\nLDA #49\nOUT\nHLT\n', '', 'HI'),
      asmCase('LDA #41\nOUT\nADD #01\nSTA 7F\nEOR #44\nJZE 10\nLDA 7F\nJMP 02\nHLT\n', '', 'ABC'),
      asmCase('LDX #03\nGET\nSTA 40,X\nADI #FF\nJPC 02\nLDX #FC\nLDA 44,X\nOUT\nADI #01\nJPC 16\nJMP 0C\nHLT\n', 'WXYZ', 'ZYXW'),
    ],
  },
})
program({
  id: 'countdown',
  name: 'COUNTDOWN',
  title: 'Countdown',
  at: at(1.5, 18),
  needs: ['asm'],
  desc: 'Read a digit and print every digit from it down to 0, then halt. 3 prints 3210.',
  hint: 'Print, subtract one, and stop after printing "0".',
  program: { cases: [{ keys: '3', text: '3210' }, { keys: '0', text: '0' }, { keys: '9', text: '9876543210' }] },
})
program({
  id: 'fib',
  name: 'FIB',
  title: 'Fibonacci',
  at: at(0.5, 19),
  needs: ['countdown'],
  desc: 'Print the Fibonacci numbers below 256 in decimal, separated by spaces, then halt.',
  hint: 'Print a number by counting how many times 100, then 10, go into it, skipping leading zeros. SUB’s carry says whether it went.',
  program: { cases: [{ text: '0 1 1 2 3 5 8 13 21 34 55 89 144 233' }] },
})
program({
  id: 'mul',
  name: 'MUL',
  title: 'Multiply',
  at: at(1.5, 19),
  needs: ['countdown'],
  desc: 'Read two digits and print their product in decimal and a newline, again and again.',
  hint: 'Add the first number to a total as many times as the second says.',
  program: { cases: [{ keys: '78', text: '56\n' }, { keys: '00', text: '0\n' }, { keys: '991905', text: '81\n9\n0\n' }] },
})
program({
  id: 'div',
  name: 'DIV',
  title: 'Divide',
  at: at(1.5, 20),
  needs: ['mul'],
  desc: 'Read two two-digit decimal numbers, the second not zero, and print the quotient, a space, the remainder and a newline, again and again. 9907 prints 14 1.',
  hint: 'Subtract the divisor until it no longer goes, counting.',
  program: { cases: [{ keys: '9907', text: '14 1\n' }, { keys: '0503', text: '1 2\n' }, { keys: '00992001', text: '0 0\n20 0\n' }] },
})
program({
  id: 'primes',
  name: 'PRIMES',
  title: 'Primes',
  at: at(1, 21),
  needs: ['div', 'fib'],
  desc: 'Print the prime numbers below 100, separated by spaces, then halt.',
  hint: 'Try dividing each number by the numbers below it, from 2.',
  program: { limit: 250000, cases: [{ text: '2 3 5 7 11 13 17 19 23 29 31 37 41 43 47 53 59 61 67 71 73 79 83 89 97' }] },
})
program({
  id: 'reverse',
  name: 'REVERSE',
  title: 'Reverse',
  at: at(2.5, 19),
  needs: ['countdown'],
  desc: 'Read a line of up to 32 characters, and when Newline comes, print the line backwards and a newline. Again and again.',
  hint: 'Store the characters with STA buffer,X, counting X up, then print them counting down.',
  program: { cases: [{ keys: 'RELAY\n', text: 'YALER\n' }, { keys: 'AB\nC\n', text: 'BA\nC\n' }, { keys: '\n', text: '\n' }] },
})
program({
  id: 'sort',
  name: 'SORT',
  title: 'Sort',
  at: at(2.5, 20),
  needs: ['reverse'],
  desc: 'Read a line of up to 32 characters, and when Newline comes, print its characters in ASCII order and a newline. Again and again.',
  hint: 'Store the line, then repeatedly find, print and remove the smallest character.',
  program: { cases: [{ keys: 'RELAY\n', text: 'AELRY\n' }, { keys: 'BANANA\n', text: 'AAABNN\n' }, { keys: 'Z9 A\n', text: ' 9AZ\n' }] },
})

level({
  id: 'sandbox',
  name: 'SANDBOX',
  title: 'Sandbox',
  at: at(0, 23),
  sandbox: true,
  ins: ['A', 'B'],
  outs: ['Y'],
  desc: 'Build any component you like. Name its inputs and outputs below. There are no tests: drag a design to the parts sidebar on the levels screen to use it as a chip.',
  hint: 'A design with no Delay parts and at most ten inputs runs as a lookup table wherever you place it.',
})

for (const l of L) {
  l.needs ??= []
  l.parts ??= []
  ;[l.x, l.y] = l.at
}
export const levels = L
// The map's chapters, each starting at a row of the map.
export const chapters = [
  [0, 'Gates'],
  [4, 'Logic'],
  [5, 'Arithmetic · memory · displays'],
  [10, 'The computer'],
  [14, 'Programs'],
  [23, 'Sandbox'],
]
export const chapterOf = (l) => (l ? chapters.findLast(([y]) => l.y >= y)[1] : 'My designs')
export const byId = Object.fromEntries(levels.map((l) => [l.id, l]))
// The basic parts open on a level: its own and those of every level it
// builds on.
export function partsOf(l) {
  const seen = new Set(),
    parts = new Set(),
    todo = [l]
  while (todo.length) {
    const x = todo.pop()
    if (seen.has(x.id)) continue
    seen.add(x.id)
    x.parts.forEach((p) => parts.add(p))
    todo.push(...x.needs.map((k) => byId[k]))
  }
  return l.sandbox ? null : parts
}
export const courseOrder = [...levels].sort((a, b) => a.y - b.y || a.x - b.x)
export const missing = (l, wins) => l.needs.filter((id) => !wins[id])
export const ready = (wins, from) =>
  courseOrder
    .filter((l) => !l.sandbox && !wins[l.id] && !missing(l, wins).length)
    .sort((a, b) => Number(b.needs.includes(from)) - Number(a.needs.includes(from)))
