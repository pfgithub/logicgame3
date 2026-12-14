import { physicalPanel } from './panels.mjs'
import { compile, bitAt } from './engine.mjs'
import { ops, hardware, contacts } from './projects.mjs'

// The backplane routes signals and clocks only. Each socket has its own
// compiled instance, even when several sockets use the same saved design.
export function computer(lib, wins, image) {
  const socket = (name) => {
    const chip = lib[wins[name]]
    return compile(chip, chip.design, lib)
  }
  const cpu = socket('CPU'),
    control = socket('CONTROL'),
    data = socket('BANK'),
    editor = socket('EDITOR'),
    panel = socket('PANEL')
  const read = (bank, addr) => bank.run(addr << 4)
  const key = (code, word = 0) => editor.run(code | contacts(word >> 4, word & 15), true)
  image.forEach((word) => key(8, word))
  key(4)
  const fetch = (i) => editor.run((1 << 23) | (i << 24)) & 255
  let halted, cycles, output
  function reset() {
    cpu.reset()
    data.reset()
    halted = false
    cycles = 0
    output = []
  }
  reset()
  return {
    reset,
    fetch,
    get addr() {
      return (editor.run(0) >> 8) & 15
    },
    get state() {
      return { halted, cycles, output, pc: cpu.run(0) >> 4, q: cpu.run(0) & 15 }
    },
    preview: (op, arg) => editor.run(contacts(op, arg)) >> 12,
    lamps(word) {
      const p = lib[wins.PANEL],
        v = panel.run(word)
      return physicalPanel({ ...p, panel: [8, 1] }, p.design).cells.map(
        (k) => k && bitAt(v, p.outs.indexOf(k)),
      )
    },
    key,
    tick(input) {
      if (halted || cycles >= 512) return
      const { pc, q } = this.state,
        word = fetch(pc),
        arg = word & 15
      const c = control.run((word >> 4) | (q === 0 ? 16 : 0))
      cycles++
      if (c & 128) {
        halted = true
        return
      }
      const d = (c & 4 ? arg : 0) | (c & 8 ? input : 0) | (c & 16 ? read(data, arg) : 0)
      if (c & 32) data.run(256 + arg * 16 + q, true)
      if (c & 64) output.push(q)
      cpu.run(((c & 3) << 4) | d, true)
    },
  }
}

export function softwareReport(s, make) {
  const rows = []
  const m = make?.()
  let error = m ? '' : 'Complete the hardware sockets to run this program.'
  for (let bits = 0; bits < 16; bits++) {
    const expected = s.fn(bits)
    m?.reset()
    if (m)
      while (!m.state.halted && m.state.cycles < 512 && m.state.output.length <= expected.length)
        m.tick(bits)
    const actual = m?.state.output || []
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
      const want = expected[i],
        got = actual[i],
        bad = want !== got
      if (bad)
        error ||=
          'Input ' +
          bits +
          ' · output ' +
          (i + 1) +
          ' expected ' +
          (want ?? 'halt') +
          ', got ' +
          (got ?? 'no value')
      rows.push({ bits, want, got, bad })
    }
    if (m && !m.state.halted) {
      error ||= 'Input ' + bits + ' · program must halt within 512 clocks.'
      rows.at(-1).bad = true
    }
  }
  return { rows, error }
}
const H = (x) => x.toString(16).toUpperCase()
export function mountConsole(root, s, db, save, bindLevels, byName) {
  const missing = hardware.filter((k) => !db.wins[k])
  const image = ((db.programs ??= {})[s.name] ??= Array(16).fill(160))
  const make = missing.length ? null : () => computer(db.lib, db.wins, image)
  const m = make?.()
  root.innerHTML = '<h2>Assembly bench</h2><p>16 instructions · 4-bit data · 512 clocks per test</p>'
  if (!m) {
    root.innerHTML +=
      '<p>Build these sockets to power up your machine. The timeline already shows each expected output.</p><div class="cards">' +
      missing.map((k) => '<button data-level="' + byName[k].index + '">' + k + '</button>').join('') +
      '</div>'
    bindLevels(root)
    return { report: () => softwareReport(s, null) }
  }
  let op = m.fetch(0) >> 4,
    arg = m.fetch(0) & 15,
    input = 0,
    timer
  const buttons = (a, k) =>
    a.map((v, i) => '<button data-' + k + '="' + i + '">' + v + '</button>').join('')
  root.innerHTML += `<div class="consoleGrid"><div id="words"></div><div>
 <div class="label">Instruction · operand</div><div id="monitor"></div>
 <div id="opkeys">${buttons(ops, 'op')}</div>
 <div id="hexkeys">${buttons(
   Array.from({ length: 16 }, (_, i) => H(i)),
   'digit',
 )}</div>
 <div><button id="prev">←</button><button id="next">→</button><button id="home">Home</button><button id="enter" class="primary">Write ↵</button><button id="back">⌫</button></div>
 <p>Type a mnemonic, a hex digit and Enter. Arrows browse memory. Backspace clears the previous word to HLT. Writes save immediately.</p>
 <div id="cpuinfo"></div><button id="input">Input 0</button><button id="step">Step</button><button id="run">Run</button><button id="restart">Reset</button><p id="stream"></p><div id="outputLights"></div>
 </div></div><p>JMP jumps · JZ jumps if zero · LDI loads a constant · ADD and XOR use the operand · IN reads Input · OUT emits Q · ST stores Q at address D · LD loads from D · ADM adds from D · HLT stops.</p>`
  const el = (id) => root.querySelector('#' + id)
  const lights = (w) =>
    m
      .lamps(w)
      .map((b) => '<i class="' + (b ? 'hot' : '') + '"></i>')
      .join('')
  let keys = '',
    awaitDigit = false
  function show() {
    const { pc, q, cycles, halted, output } = m.state
    el('words').innerHTML = image
      .map((_, i) => {
        const w = m.fetch(i)
        return (
          '<div class="' +
          (i === m.addr ? 'cursor' : '') +
          '">' +
          (pc === i ? '▶ ' : '  ') +
          H(i) +
          '  ' +
          (ops[w >> 4] ?? '???').padEnd(3) +
          ' ' +
          H(w & 15) +
          ' ' +
          lights(w) +
          '</div>'
        )
      })
      .join('')
    el('monitor').innerHTML = (keys || ops[op]) + ' ' + H(arg) + ' ' + lights(m.preview(op, arg))
    el('cpuinfo').textContent =
      'PC ' + H(pc) + ' · Q ' + H(q) + ' · ' + cycles + ' clocks' + (halted ? ' · halted' : '')
    el('outputLights').innerHTML = lights(output.at(-1) ?? 0)
    el('stream').textContent = 'Output · ' + output.map(H).join(' ')
    el('run').textContent = timer ? 'Pause' : 'Run'
  }
  function stop() {
    clearInterval(timer)
    timer = null
  }
  function edit(k) {
    stop()
    awaitDigit = false
    keys = ''
    if (k === -1) {
      m.key(2)
      m.key(8, 160)
      m.key(2)
    } else m.key(k, op * 16 + arg)
    if (k === 8 || k === -1) {
      for (let i = 0; i < 16; i++) image[i] = m.fetch(i)
      m.reset()
      save()
    }
    const w = m.fetch(m.addr)
    op = w >> 4
    arg = w & 15
    show()
  }
  for (const [id, k] of Object.entries({ prev: 2, next: 1, home: 4, enter: 8, back: -1 }))
    el(id).onclick = () => edit(k)
  function mnemonic(i) {
    keys = ''
    op = i
    awaitDigit = true
    show()
  }
  function digit(i) {
    keys = ''
    arg = i
    awaitDigit = false
    show()
  }
  for (const b of root.querySelectorAll('[data-op]')) b.onclick = () => mnemonic(+b.dataset.op)
  for (const b of root.querySelectorAll('[data-digit]')) b.onclick = () => digit(+b.dataset.digit)
  el('input').onclick = () => {
    input = (input + 1) % 16
    el('input').textContent = 'Input ' + H(input)
  }
  el('restart').onclick = () => {
    stop()
    m.reset()
    show()
  }
  el('step').onclick = () => {
    m.tick(input)
    if (m.state.halted || m.state.cycles >= 512) stop()
    show()
  }
  el('run').onclick = () => {
    if (timer) stop()
    else timer = setInterval(el('step').onclick, 100)
    show()
  }
  show()
  return {
    stop: () => {
      stop()
      show()
    },
    report: () => softwareReport(s, make),
    keydown(e) {
      const k = e.key.toUpperCase()
      const command = { ARROWLEFT: 2, ARROWRIGHT: 1, HOME: 4, ENTER: 8, BACKSPACE: -1 }[k]
      if (command !== undefined) {
        e.preventDefault()
        edit(command)
      } else if (/^[0-9A-Z]$/.test(k)) {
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
    },
  }
}
