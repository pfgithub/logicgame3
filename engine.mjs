import { lampMap, physicalPanel, lampLabel } from './panels.mjs'
// Ports are named instance.pin. Each compiled instance owns its state slots.
export const primitives = {
  NOT: { ins: ['A'], outs: ['Y'] },
  DIODE: { ins: ['A'], outs: ['Y'] },
  DELAY: { ins: ['D'], outs: ['Q'], state: true },
}
export function compile(spec, design, library, strict = true, unfold = false) {
  const aliases = new Map(),
    ids = new Map([
      ['0', 0],
      ['1', 1],
    ]),
    ops = [],
    delays = [],
    missing = []
  let size = 2
  const folded = new Map()
  const inputs = spec.ins.map((x) => (ids.set(x, size), size++))
  // A design saves the state of the Delay parts it holds, as values that
  // differ from what each placed chip saved for its own. A Delay starts
  // from the outermost design that names it, and is off if none does.
  const named = [],
    saved = []
  const startOf = (name, scopes) => {
    for (const { cut, state } of scopes) {
      const v = state?.[name.slice(cut)]
      if (v !== undefined) return v
    }
    return 0
  }
  const stack = [['', spec, design, [{ cut: 0, state: design.state }]]]
  while (stack.length) {
    const [path, s, d, scopes] = stack.pop()
    // Create one reduction per driven net, shared by all its sinks.
    const nets = new Map()
    const qualify = (v) => (v === '0' || v === '1' ? v : path + v)
    const src = (k) => {
      const v = d.wires[k]
      if (!v) {
        missing.push(path + k)
        return '0'
      }
      if (!Array.isArray(v)) return qualify(v)
      if (v.length === 1) return qualify(v[0])
      const key = v.join(',')
      if (!nets.has(key)) {
        let source = qualify(v[0])
        for (let i = 1; i < v.length; i++) {
          const name = '#' + size
          ids.set(name, size)
          ops.push({ a: [source, qualify(v[i])], o: [size++] })
          source = name
        }
        nets.set(key, source)
      }
      return nets.get(key)
    }
    for (const out of s.outs) aliases.set(path + out, src(out))
    for (const n of d.nodes) {
      if (n.type === 'LAMP') continue
      if (n.type === '0' || n.type === '1') {
        ids.set(path + n.id + '.Y', Number(n.type))
        continue
      }
      const c = primitives[n.type] || library[n.type]
      if (!c) throw Error('Missing chip ' + n.type)
      const p = path + n.id + '.',
        a = c.ins.map((x) => src(n.id + '.' + x))
      // A diode passes its input on unchanged, but only forward: its output
      // net is separate, so whatever joins that net never reaches the input.
      if (n.type === 'DIODE') {
        aliases.set(p + 'Y', a[0])
        continue
      }
      if (c.design && (!c.table || unfold)) {
        c.ins.forEach((x, i) => aliases.set(p + x, a[i]))
        stack.push([p, c, c.design, [...scopes, { cut: p.length, state: c.design.state }]])
      } else {
        if (c.table && c.design) folded.set(p, { c, a })
        const o = c.outs.map((x) => (ids.set(p + x, size), size++))
        if (n.type === 'DELAY') {
          delays.push([o[0], a[0]])
          named.push(p.slice(0, -1))
          saved.push(startOf(p.slice(0, -1), scopes.slice(1)), startOf(p.slice(0, -1), scopes))
        }
        // A NOT is one gate delay. A folded chip adds the delay its own
        // design measured; joining wires adds none.
        else if (c.table) {
          if (c.delay === undefined) throw Error('Chip ' + n.type + ' has no measured delay.')
          ops.push({ a, o, table: c.table, delay: c.delay })
        } else ops.push({ a, o, delay: 1 })
      }
    }
  }
  if (strict && missing.length) throw Error('Connect ' + missing[0] + ' first.')
  function resolve(k) {
    const chain = []
    while (aliases.has(k)) {
      chain.push(k)
      k = aliases.get(k)
      if (chain.length > aliases.size) throw Error('Wire loop')
    }
    if (!ids.has(k)) throw Error('Unknown signal ' + k)
    const i = ids.get(k)
    for (const name of chain) {
      ids.set(name, i)
      aliases.delete(name)
    }
    return i
  }
  const outputs = spec.outs.map(resolve)
  const next = delays.map((d) => resolve(d[1])),
    temp = new Uint8Array(next.length)
  const users = new Array(size),
    ready = [],
    pending = new Uint32Array(ops.length)
  for (const op of ops) for (const x of op.o) users[x] = []
  ops.forEach((op, i) => {
    for (let i = 0; i < op.a.length; i++) op.a[i] = resolve(op.a[i])
    for (const x of op.a)
      if (users[x]) {
        users[x].push(i)
        pending[i]++
      }
    if (!pending[i]) ready.push(i)
  })
  const v = new Uint8Array(size),
    blocks = [],
    tables = []
  // A compact instruction stream keeps long runs of primitive gates in the CPU cache.
  const stream = new Uint32Array(ops.length * 3)
  let end = 0,
    lines = []
  const large = ops.length > 4096

  function flush() {
    if (lines.length) blocks.push({ at: end, code: new Function('v', 't', lines.join('\n')) })
    lines = []
  }
  const depthAt = new Uint32Array(size)
  let depth = 0
  for (let j = 0; j < ready.length; j++) {
    const { a, o, table, delay = 0 } = ops[ready[j]],
      ref = (i) => 'v[' + i + ']'
    // The longest chain of gates, from an input or Delay to an output or Delay.
    let level = delay
    for (const x of a) level = Math.max(level, depthAt[x] + delay)
    for (const x of o) depthAt[x] = level
    depth = Math.max(depth, level)
    const invert =
      a.length === 1 &&
      (!table || (o.length === 1 && table.length === 2 && table[0] === 1 && table[1] === 0))
    if (large && (!table || invert)) {
      flush()
      stream[end++] = o[0]
      stream[end++] = a[0]
      stream[end++] = invert ? 0xffffffff : a[1]
    } else if (!table && !invert) lines.push(ref(o[0]) + '=' + ref(a[0]) + '|' + ref(a[1]) + ';')
    else if (invert) lines.push(ref(o[0]) + '=1^' + ref(a[0]) + ';')
    else {
      const idx = a.map((x, i) => '(' + ref(x) + '<<' + i + ')').join('|') || '0'
      const t = tables.push(table) - 1
      lines.push('var z=t[' + t + '][' + idx + '];')
      o.forEach((x, i) => lines.push(ref(x) + '=(z>>' + i + ')&1;'))
    }
    for (const x of o) for (const i of users[x]) if (!--pending[i]) ready.push(i)
    if (lines.length >= 512) flush()
  }
  if (ready.length !== ops.length) {
    // A folded function can appear to depend on an unrelated input.
    // Confirm the actual path through the original implementation.
    if (folded.size) return compile(spec, design, library, strict, true)
    throw Error('Feedback loop. Add a delay to store the signal.')
  }
  flush()
  // Back to the state the design saved.
  function reset() {
    v.fill(0)
    v[1] = 1
    for (let i = 0; i < delays.length; i++) v[delays[i][0]] = saved[2 * i + 1]
  }
  reset()
  function run(bits, tick = false) {
    for (let i = 0; i < inputs.length; i++) v[inputs[i]] = bitAt(bits, i)
    let j = 0
    for (let i = 0; i <= blocks.length; i++) {
      const stop = i === blocks.length ? end : blocks[i].at
      for (; j < stop; j += 3) {
        const b = stream[j + 2],
          a = v[stream[j + 1]]
        v[stream[j]] = b === 0xffffffff ? 1 ^ a : a | v[b]
      }
      if (i < blocks.length) blocks[i].code(v, tables)
    }
    // Observe every output at the same instant, before the active edge.
    let result = 0
    if (outputs.length > 32) {
      // In 32-bit words, joined once through hex.
      let hex = ''
      for (let w = Math.ceil(outputs.length / 32) - 1; w >= 0; w--) {
        let x = 0
        for (let i = Math.min(outputs.length, w * 32 + 32) - 1; i >= w * 32; i--) x = (x << 1) | v[outputs[i]]
        hex += (x >>> 0).toString(16).padStart(8, '0')
      }
      result = BigInt('0x' + hex)
    } else {
      for (let i = 0; i < outputs.length; i++) result |= v[outputs[i]] << i
      result >>>= 0
    }
    if (tick) {
      for (let i = 0; i < next.length; i++) temp[i] = v[next[i]]
      for (let i = 0; i < next.length; i++) v[delays[i][0]] = temp[i]
    }
    return result
  }
  // Reconstruct the interior of a folded, stateless instance only when a
  // probe or the viewport requests it. Cache until its input word changes.
  function read(key) {
    if (ids.has(key) || aliases.has(key)) return v[resolve(key)]
    for (let i = key.indexOf('.'); i >= 0; i = key.indexOf('.', i + 1)) {
      const instance = folded.get(key.slice(0, i + 1))
      if (!instance) continue
      const { c, a } = instance
      const word = a.reduce((bits, k, j) => bits | (v[k] << j), 0)
      instance.vm ??= compile(c, c.design, library)
      if (instance.word !== word) {
        instance.vm.run(word)
        instance.word = word
      }
      return instance.vm.read(key.slice(i + 1))
    }
    throw Error('Unknown signal ' + key)
  }
  return {
    run,
    read,
    missing,
    state: next.length,
    operations: ops.length,
    depth,
    reset,
    // Every Delay off.
    clear() {
      for (const [o] of delays) v[o] = 0
    },
    // The state to save with the design: each Delay that differs from what
    // its chip saved for it.
    held() {
      const state = {}
      for (let i = 0; i < delays.length; i++)
        if (v[delays[i][0]] !== saved[2 * i]) state[named[i]] = v[delays[i][0]]
      return state
    },
  }
}

export const bitAt = (word, i) =>
  typeof word === 'bigint' ? Number((word >> BigInt(i)) & 1n) : i >= 32 ? 0 : (word >>> i) & 1

// Clocked cases are observed just before each rising edge. Wide combinational
// tasks provide directed vectors instead of claiming an exhaustive proof.
export function vectors(s) {
  if (s.vectors) return s.vectors()
  if (!s.step) return Array.from({ length: 2 ** s.ins.length }, (_, i) => i)
  let seed = 1701
  return Array.from({ length: 1024 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return s.start?.[i] ?? (i < 16 ? i : seed >>> 16) % 2 ** s.ins.length
  })
}

// Program levels type keys into the machine on the board and read what it
// prints. Each case starts from the design's saved state, holds Run low for
// one tick to send the CPU to address 0, then runs. A key is pressed only
// while the program waits for one, and the run ends when it halts, or waits
// with no keys left.
export function runProgram(s, vm, keys, limit = s.program.limit) {
  const pin = (k) => s.ins.indexOf(k),
    out = (k) => s.outs.indexOf(k)
  const run = 1 << pin('Run'),
    press = 1 << pin('Press'),
    key = pin('Key0'),
    char = out('Char0')
  const [print, wait, halt] = ['Print', 'Wait', 'Halt'].map((k) => 1 << out(k))
  vm.reset()
  vm.run(0, true)
  let text = '',
    next = 0,
    pressed = false,
    pressing = false
  for (let t = 1; t <= limit; t++) {
    let bits = run
    if (pressing) bits |= press | ((keys.charCodeAt(next++) & 127) << key)
    const r = Number(vm.run(bits, true))
    if (r & print) text += String.fromCharCode((r >> char) & 127)
    if (r & halt) return { text, ticks: t, done: true }
    pressed = (pressed || pressing) && !!(r & wait)
    pressing = false
    if (r & wait && !pressed) {
      if (next >= keys.length) return { text, ticks: t, done: true }
      pressing = true
    }
  }
  return { text, ticks: limit, done: false }
}
export function programReport(s, d, lib, vm) {
  let error = '',
    cycles = 0,
    slowest = 0
  try {
    vm ??= compile(s, d, lib, false)
    if (vm.missing.length) throw Error('Connect ' + vm.missing[0] + ' first.')
  } catch (e) {
    error = e.message
    vm = null
  }
  const rows = s.program.cases.map(({ keys = '', text: want }, i) => {
    if (!vm) return { bits: i, keys, want, got: undefined, bad: false }
    const r = runProgram(s, vm, keys)
    cycles += r.ticks
    slowest = Math.max(slowest, r.ticks)
    const bad = r.text !== want || !r.done
    if (bad && !error) {
      const at = [...want].findIndex((c, j) => r.text[j] !== c)
      error =
        'Case ' + (i + 1) + ' · ' +
        (!r.done && r.text === want
          ? 'still running after ' + s.program.limit + ' ticks'
          : at < 0
            ? 'printed too much: ' + JSON.stringify(r.text.slice(want.length, want.length + 12))
            : 'character ' + (at + 1) + ' should be ' + JSON.stringify(want[at]) + ', got ' + JSON.stringify(r.text[at] ?? 'nothing'))
    }
    return { bits: i, keys, want, got: r.text, bad, ticks: r.ticks }
  })
  return { rows, error, cycles, slowest }
}

export function analyze(s, d, lib) {
  if (s.program) return programReport(s, d, lib)
  let vm,
    lamps,
    error,
    state = 0
  try {
    vm = compile(s, d, lib, false)
    if (vm.missing.length) {
      let label = vm.missing[0]
      if (s.panel && s.outs.includes(label)) {
        const pos = physicalPanel(s, d)?.cells.indexOf(label)
        if (pos >= 0) label = lampLabel(...s.panel, pos) + ' on the grid'
      }
      throw Error('Connect ' + label + ' first.')
    }
    if (!s.step && vm.state) throw Error('This level requires combinational logic. Remove storage.')
  } catch (e) {
    error = e.message
  }
  if (s.panel)
    try {
      lamps = lampMap(s, physicalPanel(s, d))
    } catch (e) {
      error = e.message
    }
  const rows = vectors(s).map((bits, index) => {
    const want = s.step ? (s.view ? s.view(state, bits) : state) : s.fn(bits)
    if (s.step) state = s.step(state, bits)
    const raw = vm?.run(bits, !!s.step)
    let got = raw
    if (lamps && raw !== undefined) {
      got = 0n
      for (const { actual, expected } of lamps)
        if (actual >= 0 && bitAt(raw, actual)) got |= 1n << BigInt(expected)
      if (s.outs.length <= 32) got = Number(got)
    }
    const bad = got !== want
    if (bad && !error) {
      const loc = s.step ? 'Clock ' + index : 'Input ' + bits
      const lamp = lamps?.find(({ expected }) => bitAt(want, expected) !== bitAt(got, expected))
      error = lamp
        ? loc +
          ' · Row ' +
          lamp.row +
          ', column ' +
          lamp.col +
          ' should be ' +
          bitAt(want, lamp.expected)
        : loc + ' · expected ' + want + ', got ' + got
    }
    return { bits, want, got, raw, bad }
  })
  return { rows, error }
}

export function verify(s, d, lib, report = analyze(s, d, lib)) {
  if (report.error) throw Error(report.error)
  return {
    ins: s.ins,
    outs: s.outs,
    name: s.name,
    panel: s.panel,
    groupWidth: s.groupWidth,
    groupHeight: s.groupHeight,
    design: d,
    delay: compile(s, d, lib).depth,
    table:
      !s.step && !s.program && !s.vectors && s.ins.length <= 10 && s.outs.length <= 32
        ? report.rows.map((r) => r.raw)
        : null,
  }
}
