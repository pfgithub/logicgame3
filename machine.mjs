import { compile } from './engine.mjs'
import { ops, contacts, pin, machinePins } from './projects.mjs'

// The pins of a program level, as bits of the input and output words.
const RUN = 1 << machinePins.ins.indexOf('Run'),
  IN = machinePins.ins.indexOf('In0'),
  OUT = pin('Out'),
  HALT = pin('Halt')
const field = (word, name, n) => (word >>> machinePins.outs.indexOf(name + 0)) & ((1 << n) - 1)
export const LIMIT = 512

// Run the computer on the board for one input, from the design's saved
// state: a tick with Run low returns PC to 0, then each tick runs one
// instruction until Halt. Only the Out and Halt pins are read.
export function runProgram(vm, input, until = Infinity) {
  vm.reset()
  const word = input << IN
  vm.run(word, true)
  const output = []
  let cycles = 0,
    halted = false
  while (cycles < LIMIT && output.length < until) {
    const r = vm.run(word | RUN, true)
    cycles++
    if (r & OUT) output.push(r & 15)
    if (r & HALT) {
      halted = true
      break
    }
  }
  return { output, cycles, halted }
}

export function programReport(s, d, lib) {
  const rows = []
  let vm,
    error = '',
    cycles = 0,
    slowest = 0
  try {
    vm = compile(s, d, lib, false)
    if (vm.missing.length) throw Error('Connect ' + vm.missing[0] + ' first.')
  } catch (e) {
    error = e.message
    vm = null
  }
  for (let bits = 0; bits < 16; bits++) {
    const expected = s.fn(bits)
    const run = vm ? runProgram(vm, bits, expected.length + 1) : { output: [], halted: true, cycles: 0 }
    cycles += run.cycles
    slowest = Math.max(slowest, run.cycles)
    const actual = run.output
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
      const want = expected[i],
        got = vm ? actual[i] : undefined,
        bad = !!vm && want !== got
      if (bad)
        error ||=
          'Input ' + bits + ' · output ' + (i + 1) + ' expected ' + (want ?? 'halt') + ', got ' + (got ?? 'no value')
      rows.push({ bits, want, got, bad, emission: i })
    }
    if (vm && !run.halted) {
      error ||= 'Input ' + bits + ' · program must halt within ' + LIMIT + ' clocks.'
      rows.at(-1).bad = true
    }
  }
  return { rows, error, cycles, slowest }
}

const H = (x) => x.toString(16).toUpperCase()
// The console drives the keypad, Run and In pins of the board and shows its
// output pins. It holds nothing itself: memory is the state of the board.
// io.read() returns the outputs for the current inputs; io.drive(bits,
// tick) sets the inputs and, with tick, advances the clock once.
export function mountConsole(root, io) {
  let op = 0,
    arg = 0,
    input = 0,
    run = false,
    keys = '',
    awaitDigit = false,
    stream = []
  root.tabIndex = 0
  const buttons = (a, k) => a.map((v, i) => '<button data-' + k + '="' + i + '">' + v + '</button>').join('')
  root.innerHTML = `<h2>Assembly console</h2><p>Drives the keypad, Run and In pins of the computer on the board. Click here, then type a mnemonic, a hex digit and Enter.</p>
 <div class="label">Key · word at the cursor</div><div id="monitor"></div>
 <div id="opkeys">${buttons(ops, 'op')}</div>
 <div id="hexkeys">${buttons(
   Array.from({ length: 16 }, (_, i) => H(i)),
   'digit',
 )}</div>
 <div><button id="prev">←</button><button id="next">→</button><button id="home">Home</button><button id="enter" class="primary">Write ↵</button><button id="back">⌫</button></div>
 <div id="cpuinfo"></div>
 <div><button id="input">Input 0</button><button id="run">Run</button><button id="restart" title="One tick with Run low returns PC to 0">Restart</button></div>
 <p id="stream"></p>
 <p>Run high executes one instruction per clock tick: use Step or Play below. JMP jumps · JZ jumps if zero · LDI loads a constant · ADD and XOR use the operand · IN reads Input · OUT emits Q · ST stores Q at address D · LD loads from D · ADM adds from D · HLT stops.</p>`
  const el = (id) => root.querySelector('#' + id)
  const lights = (w) =>
    Array.from({ length: 8 }, (_, i) => '<i class="' + ((w >> (7 - i)) & 1 ? 'hot' : '') + '"></i>').join('')
  const word = (w) => (ops[w >> 4] ?? '???').padEnd(3) + ' ' + H(w & 15)
  const held = () => contacts(op, arg) | (run ? RUN : 0) | (input << IN)
  function show() {
    const r = io.read()
    if (r === undefined) {
      el('monitor').textContent = 'Place your computer and connect its pins.'
      el('cpuinfo').textContent = ''
      return
    }
    const key = field(r, 'Key', 8),
      code = field(r, 'Code', 8)
    el('monitor').innerHTML =
      (keys || word(key)) + ' ' + lights(key) + '\n' + H(field(r, 'Addr', 4)) + '  ' + word(code) + ' ' + lights(code)
    el('cpuinfo').textContent =
      'PC ' + H(field(r, 'PC', 4)) + ' · Q ' + H(r & 15) + (r & HALT ? ' · halted' : '')
    el('stream').textContent = 'Output · ' + stream.map(H).join(' ')
    el('run').classList.toggle('chosen', run)
  }
  // Keys stay held between presses, so Key shows what Enter would write.
  function hold() {
    io.drive(held(), false)
    show()
  }
  function press(k) {
    awaitDigit = false
    keys = ''
    run = false
    // Backspace steps back, writes HLT there and steps back again.
    const keyed = contacts(op, arg)
    const steps = k === -1 ? [keyed | 2, contacts(10, 0) | 8, keyed | 2] : [keyed | k]
    for (const x of steps) io.drive(x | (input << IN), true)
    hold()
  }
  for (const [id, k] of Object.entries({ prev: 2, next: 1, home: 4, enter: 8, back: -1 }))
    el(id).onclick = () => press(k)
  function mnemonic(i) {
    keys = ''
    op = i
    awaitDigit = true
    hold()
  }
  function digit(i) {
    keys = ''
    arg = i
    awaitDigit = false
    hold()
  }
  for (const b of root.querySelectorAll('[data-op]')) b.onclick = () => mnemonic(+b.dataset.op)
  for (const b of root.querySelectorAll('[data-digit]')) b.onclick = () => digit(+b.dataset.digit)
  el('input').onclick = () => {
    input = (input + 1) % 16
    el('input').textContent = 'Input ' + H(input)
    hold()
  }
  el('run').onclick = () => {
    run = !run
    hold()
  }
  el('restart').onclick = () => {
    stream = []
    io.drive(held() & ~RUN, true)
    hold()
  }
  root.onkeydown = (e) => {
    const k = e.key.toUpperCase()
    const command = { ARROWLEFT: 2, ARROWRIGHT: 1, HOME: 4, ENTER: 8, BACKSPACE: -1 }[k]
    e.stopPropagation()
    if (command !== undefined) {
      e.preventDefault()
      press(command)
    } else if (/^[0-9A-Z]$/.test(k) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const prefix = keys + k
      if (awaitDigit && ops[op] === 'LD' && k === 'I') mnemonic(1)
      else if (awaitDigit && /^[0-9A-F]$/.test(k)) digit(parseInt(k, 16))
      else if (ops.includes(prefix)) mnemonic(ops.indexOf(prefix))
      else if (ops.some((x) => x.startsWith(prefix))) {
        keys = prefix
        show()
      } else if (/^[0-9A-F]$/.test(k)) digit(parseInt(k, 16))
      else {
        keys = ''
        show()
      }
    }
  }
  hold()
  return {
    show,
    // After each clock tick, with the outputs read just before the edge.
    ticked(r) {
      if (r & OUT) stream.push(r & 15)
      show()
      return !!(r & HALT)
    },
    // Replay one input up to an emission picked on the timeline.
    inspect(vm, bits, emission) {
      input = bits
      run = true
      el('input').textContent = 'Input ' + H(input)
      stream = runProgram(vm, bits, emission + 1).output
      io.drive(held(), false)
      show()
    },
  }
}
