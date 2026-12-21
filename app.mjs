import { atlas, category, miniature } from './atlas.mjs'
import { signalGroups } from './editing.mjs'
import {
  containsLamp,
  setLampArea,
  repeatPart,
  point,
  key,
  unpack,
  equal,
  bridge,
  empty,
  initial,
  bounds,
  layout,
  relayout,
  tally,
  touching,
  insideChip,
  copyDesign,
  revive,
  ownedBy,
  blueprint,
  footprint,
  stroke,
  brush as strokeBrush,
  turnBrush,
  straight,
  axisOf,
  reach,
  paint,
  cut,
  patch,
  place,
  side,
  buried,
  clash,
  dirs,
} from './grid.mjs'
import { changes } from './tiles.mjs'
import { stretcher, isAttached, differences } from './stretch.mjs'
import { render, value, overview as drawOverview } from './render.mjs'
import { createGpu } from './gpu.mjs'
import { arrangeLamps, physicalPanel, lampLabel, panelFor } from './panels.mjs'
import { traceFeedback } from './diagnostics.mjs'
import { timeline } from './timeline.mjs'
import { compile, verify, analyze, bitAt, runProgram } from './engine.mjs'
import { levels, byId, partsOf, ready, missing, courseOrder } from './levels.mjs'
import {
  fresh,
  format,
  reviveDb,
  wins,
  openSolution,
  addSolution,
  recordPass,
  label,
  describe,
  specOf,
} from './solutions.mjs'
const $ = (id) => document.getElementById(id),
  on = (id, f) => ($(id).onclick = f)
const icon = (name) => '<svg class="icon" aria-hidden="true"><use href="icons.svg#' + name + '"/></svg>'
for (const el of document.querySelectorAll('[data-icon]'))
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon))
// Store the whole revision graph in one transaction so a draft never loses its dependencies.
const storage = await new Promise((resolve) => {
  const req = indexedDB.open('relay', 1)
  req.onupgradeneeded = () => req.result.createObjectStore('game')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => resolve(null)
})
const readSave = (name) =>
  new Promise((resolve) => {
    if (!storage) return resolve(null)
    const req = storage.transaction('game').objectStore('game').get(name)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
  })
// One save, naming levels only by their ids. A save in another format, or
// from before this one, is not loaded.
const saved = await readSave('relay-save')
const db = saved?.format === format ? reviveDb(saved) : fresh()
const theme = () => document.documentElement.classList.toggle('light', !!db.light)
theme()
let probes = [],
  failures = new Set(),
  refresh,
  selectedSample = 0,
  spaceHeld = false,
  panMoved = false,
  pinned = [],
  crumbs = [],
  lastOffset,
  focusPath,
  repeatCount = ''
const compact = () => document.body.classList.toggle('compact', db.collapsed ?? innerWidth < 750)
compact()
on('collapse', () => {
  db.collapsed = !document.body.classList.contains('compact')
  compact()
  save()
})
$('level').innerHTML = courseOrder.map((l) => `<option value="${l.id}">${l.title}</option>`).join('')
$('level').onchange = (e) => load(e.target.value)
const lib = db.lib,
  dialog = document.querySelector('dialog'),
  canvas = $('canvas')
// The board draws on the GPU. The 2D canvas on top keeps selection, hover
// and previews. WebGL2 is required.
let gpu = null
try {
  gpu = createGpu($('gl'))
} catch (e) {
  console.error(e)
}
if (!gpu) {
  document.body.innerHTML =
    '<main class="unsupported"><h1>Relay needs WebGL2</h1><p>This browser could not start WebGL2, which Relay uses to draw the board. Try a current version of Chrome, Edge, Firefox or Safari, and check that hardware acceleration is turned on.</p></main>'
  throw Error('WebGL2 is not available.')
}
document.fonts?.ready.then(() => {
  gpu.refresh()
  draw()
})
const modal = (title, body) => {
  dialog.classList.remove('mapDialog', 'traceDialog')
  dialog.querySelector('h2').textContent = title
  dialog.querySelector('article').innerHTML = body
  dialog.querySelector('article').scrollTop = 0
  if (!dialog.open) dialog.showModal()
}
on('close', () => dialog.close())
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}

// Keys typed for a level with a keyboard, waiting their turn, and the text
// its Print pin has sent since the clock was reset.
let typed = [],
  typing = false,
  pressed = false,
  waiting = true,
  printed = '',
  // The solution open in the workbench, or a read-only passing copy.
  solution,
  readonly = null,
  playing,
  areaLamp,
  display = false,
  loop = [],
  animation
const pitch = 52
let s,
  d,
  vm,
  board,
  bits,
  time,
  undo = [],
  redo = [],
  tool = 'select',
  width = 1,
  spacing = 1,
  // The brush's angle, which only R turns, and while drawing, the angle the
  // stroke ends at, which R turns then.
  strokeAngle = '|',
  strokeEnd = '|',
  size = pitch,
  cx = 0,
  cy = 0
let hover,
  // The pointer in tiles, fractions kept, for centring the wire brush.
  cursor,
  drag,
  preview,
  stamp,
  clipboard,
  marquee,
  selection = new Set()
function save() {
  if (!readonly) solution.design = d
  const failed = () => {
    $('saved').textContent = 'Unable to save locally'
  }
  if (!storage) return failed()
  const tx = storage.transaction('game', 'readwrite')
  tx.onabort = failed
  tx.oncomplete = () => {
    $('saved').innerHTML = '<i></i>Saved locally'
  }
  tx.objectStore('game').put(db, 'relay-save')
}
// Open a level's solution, or with a copy id, one of its passing copies
// read-only: the first edit makes it a new solution.
function load(id, open = {}) {
  stopClock()
  display = false
  loop = []
  closeTrace()
  hideMenu()
  probes = []
  pinned = []
  crumbs = []
  focusPath = null
  lastOffset = null
  $('crumbs').hidden = true
  $('objective').open = true
  s = byId[id] ?? levels[0]
  $('level').value = s.id
  document.activeElement?.blur()
  $('time').textContent = 'T = 0'
  $('filter').value = 'all'
  $('undo').disabled = $('redo').disabled = true
  $('search').value = ''
  $('parts').replaceChildren()
  $('verdict').textContent = ''
  db.at = s.id
  if (open.solution) db.open[s.id] = open.solution
  solution = openSolution(db, s, lib)
  readonly = open.copy ? db.copies[open.copy] : null
  d = readonly ? copyDesign(lib[readonly.id].design) : solution.design
  s = specOf(s, d)
  bits = s.id === 'or' ? 1 : 0
  typed = []
  printed = ''
  typing = false
  undo = []
  redo = []
  width = spacing = 1
  strokeAngle = '|'
  $('lanes').value = $('spacing').value = 1
  hover = null
  dialog.close()
  resetTool('select')
  $('test').disabled = !!s.sandbox
  sidebar()
  update()
  fit()
  if (readonly) notice('A passing copy is read-only. Your first edit makes it a new solution.')
}
function sidebar() {
  $('mission').innerHTML = missionHeader()
  $('badge').textContent = s.name + (wins(db)[s.id] ? ' ✓' : '')
  bindLevels($('mission'))
  truth()
  setupLamps()
  palette()
}
function setupLamps() {
  if (!s.panel) return
  const nested = d.lampGrid === 'nested'
  let message = nested
    ? 'Reading the lamps inside your chips.'
    : 'Pitch 1 packs lamps together. Arrange moves lamps and leaves wires in place. Draw custom rectangles with Lamp area.'
  try {
    physicalPanel(s, d)
  } catch (e) {
    message = e.message
  }
  $('lampTools').innerHTML =
    `<div></div><label>Pitch <input type="number" min="1" max="128" id="lampPitch" value="${d.lampPitch || 3}"></label>
 <button id="arrange">Arrange lamps</button><button id="nested" ${nested ? 'disabled' : ''} title="Use the lamps inside display chips instead of the level terminals">Use chip lamps</button>`
  $('lampTools').querySelector('div').textContent = message
  function apply(next) {
    try {
      const view = relayout(board, s, next, lib)
      if (view.lampError) throw Error(view.lampError)
      resetTool('select')
      commit(next)
      fit()
    } catch (e) {
      notice(e.message)
    }
  }
  on('arrange', () => {
    const input = $('lampPitch')
    if (!input.value || !input.reportValidity()) return
    const f = bounds(s.outs.map((k) => d.ports[k]).filter(Boolean))
    const x = Number.isFinite(f.left) ? f.left : board.shape.right + 3
    apply(arrangeLamps(s, d, x, Number.isFinite(f.y) ? f.y : 0, +input.value))
  })
  on('nested', () => {
    const next = { ...d, ports: { ...d.ports }, lampGrid: 'nested' }
    for (const k of s.outs) delete next.ports[k]
    delete next.panel
    apply(next)
  })
}
function targetGuide() {
  const {
    panel: [w, h],
  } = s
  const [cols, rows] = s.panel
  // A font shows a few characters; anything else its first inputs.
  const samples = s.id === 'font' ? [...'AZ3?'].map((c) => c.charCodeAt(0)) : [0, 1, 2, 3]
  $('truth').innerHTML = `<div class="label">Target · ${w} × ${h} lamps</div><div class="targets">${samples
    .map((x) => {
      const cells = Array.from({ length: cols * rows }, (_, i) => bitAt(s.fn(x), i))
      return `<div><div class="lights" style="--cols:${cols};--rows:${rows}">${cells.map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('')}</div><small>${s.id === 'font' ? String.fromCharCode(x) : x.toString(2).padStart(2, '0')}</small></div>`
    })
    .join('')}</div>`
}

// A sandbox design names its inputs and outputs. New pins go at the
// first free tile of their column; removed ones take their port away.
function pinEditor() {
  $('truth').innerHTML = `<div class="label">Inputs</div><input id="pinsIn" value="${s.ins.join(' ')}" aria-label="Input names">
 <div class="label">Outputs</div><input id="pinsOut" value="${s.outs.join(' ')}" aria-label="Output names">
 <button id="pinsApply">Apply pins</button><div id="pinsError"></div>`
  on('pinsApply', () => {
    try {
      const names = (id) => $(id).value.split(/[\s,]+/).filter(Boolean)
      const ins = names('pinsIn'),
        outs = names('pinsOut')
      for (const k of [...ins, ...outs])
        if (!/^[A-Za-z][A-Za-z0-9_]{0,11}$/.test(k)) throw Error(k + ': start with a letter, then letters, digits or _.')
      if (new Set([...ins, ...outs]).size < ins.length + outs.length) throw Error('Each pin needs its own name.')
      if (!outs.length) throw Error('Name at least one output.')
      if (ins.length > 32 || outs.length > 32) throw Error('Use at most 32 inputs and 32 outputs.')
      const next = { ...d, ports: {}, pins: { ins, outs } }
      const taken = (p) => board.cells.get(key(p)) || Object.values(next.ports).some((q) => q.x === p.x && q.y === p.y)
      for (const [list, x] of [
        [ins, Math.min(-5, ...s.ins.map((k) => d.ports[k].x))],
        [outs, Math.max(5, ...s.outs.map((k) => d.ports[k].x))],
      ])
        for (const k of list) {
          if (d.ports[k] && list === (s.ins.includes(k) ? ins : outs)) {
            next.ports[k] = d.ports[k]
            continue
          }
          let p = point(x, 0)
          while (taken(p)) p = point(x, p.y + 1)
          next.ports[k] = p
        }
      commit(next)
    } catch (e) {
      $('pinsError').textContent = e.message
    }
  })
}
function truth() {
  if (s.sandbox) return pinEditor()
  if (s.program) {
    const esc = (t) => t.replace(/[&<>]/g, (c) => '&#' + c.charCodeAt(0) + ';').replaceAll('\n', '⏎')
    $('truth').innerHTML =
      '<span class="label">Your machine, from its saved memory · keys typed → text printed</span>' +
      s.program.cases.map((c) => `<p class="case"><code>${esc(c.keys || '—')}</code> → <code>${esc(c.text) || '—'}</code></p>`).join('')
    return
  }
  if (s.panel && !s.step) return targetGuide()
  if (s.panel) {
    $('truth').textContent = 'Target · ' + s.panel.join(' × ') + ' lamps'
    return
  }
  if (s.step || s.ins.length > 3 || s.outs.length > 5) {
    $('truth').innerHTML =
      '<span class="label">' +
      (s.step ? 'Clocked' : 'Combinational') +
      ' · ' +
      s.ins.length +
      ' in / ' +
      s.outs.length +
      ' out</span>'
    return
  }
  const cells = (a, t) => '<' + t + '>' + a.join('</' + t + '><' + t + '>') + '</' + t + '>'
  const vals = (x, list) => list.map((_, i) => (x >> i) & 1)
  let rows = ''
  for (let n = 0; n < 2 ** s.ins.length; n++) {
    let x = parseInt(n.toString(2).padStart(s.ins.length, '0').split('').reverse().join(''), 2)
    rows +=
      '<tr class="' +
      (x === bits ? 'live' : '') +
      '">' +
      cells([...vals(x, s.ins), ...vals(s.fn(x), s.outs)], 'td') +
      '</tr>'
  }
  $('truth').innerHTML =
    '<div class="label">Truth table</div><table><tr>' +
    cells([...s.ins, ...s.outs], 'th') +
    '</tr>' +
    rows +
    '</table>'
}
function stopClock() {
  clearInterval(playing)
  playing = null
  $('playClock').innerHTML = icon('play')
  $('playClock').title = 'Play'
}
function notice(msg = '') {
  if (msg) record({ e: 'notice', msg })
  $('toast').hidden = !msg
  $('toast').textContent = msg
}
on('toast', () => notice())
function play() {
  if (playing) return stopClock()
  closeTrace()
  $('playClock').innerHTML = icon('pause')
  $('playClock').title = 'Pause'
  playing = setInterval(
    () => {
      if (!dialog.open && $('map').hidden) $('tick').click()
    },
    1000 / +$('speed').value,
  )
}
on('playClock', play)
for (const el of document.querySelectorAll('select')) el.addEventListener('change', () => el.blur())
$('speed').onchange = () => {
  if (playing) {
    stopClock()
    play()
  }
}
on('tick', (e) => {
  if (!$('drawer').hidden) closeTrace()
  if (vm) {
    const n = e.shiftKey ? 1000 : 1
    let i = 0
    while (i < n) {
      ticked(vm.run(press(), true))
      i++
    }
    time += i
    hold()
    draw()
  }
})
on('reset', () => {
  stopClock()
  closeTrace()
  vm?.clear()
  time = 0
  printed = ''
  typed = []
  hold()
  draw()
})
// A keyboard level takes the next typed key on Key0–6 with Press for one
// tick, when its Wait pin shows, or at once if it has none. The key code
// stays on the pins after.
const keyboard = () => s.ins.includes('Press') && s.ins.includes('Key0')
function press() {
  const p = s.ins.indexOf('Press')
  if (!keyboard() || !typed.length || pressed || !waiting) return bits & ~(1 << p)
  const code = typed.shift().charCodeAt(0) & 127
  for (let i = 0; i < 7; i++) {
    const j = s.ins.indexOf('Key' + i)
    if (j >= 0) bits = code & (1 << i) ? bits | (1 << j) : bits & ~(1 << j)
  }
  pressed = s.outs.includes('Wait')
  return bits | (1 << p)
}
function ticked(raw) {
  const r = Number(raw),
    out = (k) => s.outs.indexOf(k)
  if (out('Wait') >= 0) {
    waiting = !!(r & (1 << out('Wait')))
    if (!waiting) pressed = false
  }
  if (out('Print') >= 0 && r & (1 << out('Print')) && out('Char0') >= 0)
    printed = (printed + String.fromCharCode((r >> out('Char0')) & 127)).slice(-2000)
  showPrinted()
}
function showPrinted() {
  const el = $('printed')
  if (!el) return
  el.hidden = !keyboard() && !s.outs.includes('Print')
  const prints = s.outs.includes('Print')
  el.querySelector('.label').textContent = prints ? 'Printed' : 'Keyboard'
  el.querySelector('pre').hidden = !prints
  el.querySelector('pre').textContent = printed + (typing ? '▌' : '')
  el.querySelector('button').classList.toggle('active', typing)
  el.querySelector('small').textContent = typed.length ? typed.length + ' keys waiting' : ''
}
function type(e) {
  if (!typing || e.ctrlKey || e.metaKey || e.altKey) return false
  const c = e.key === 'Enter' ? '\n' : e.key === 'Backspace' ? '\b' : e.key.length === 1 ? e.key : null
  if (c === null || c.charCodeAt(0) > 127) return false
  e.preventDefault()
  typed.push(c)
  // With the clock stopped, each key runs the machine until it is taken.
  if (!playing && vm) {
    for (let i = 0; i < 5000 && typed.length; i++) ticked(vm.run(press(), true)), time++
    hold()
  }
  showPrinted()
  draw()
  return true
}

// The design keeps the state of its Delay parts, and its tests start there.
// A running clock saves at most twice a second.
let holding
function hold() {
  if (!vm) return
  d.state = vm.held()
  holding ??= setTimeout(() => {
    holding = null
    save()
  }, 500)
}

function report() {
  stopClock()
  return analyze(s, d, lib)
}
function closeTrace() {
  clearTimeout(refresh)
  $('drawer').hidden = true
  $('timeline').classList.remove('active')
  failures.clear()
}
function showTrace(result, keep = false) {
  clearTimeout(refresh)
  $('drawer').hidden = false
  $('timeline').classList.add('active')
  if (probes.length && vm) {
    vm.reset()
    for (const row of result.rows) {
      vm.run(row.bits)
      row.probes = probes.map(({ k, vertical }) => {
        const v = board.cells.get(k)
        return v ? Number(value(v, vm, vertical)) : undefined
      })
      if (s.step) vm.run(row.bits, true)
    }
  }
  timeline(
    s,
    result,
    (rows, i) => {
      selectedSample = i
      // A program case shows the machine where its run ended.
      if (s.program) {
        if (vm) runProgram(s, vm, rows[i].keys)
        bits = 1 << s.ins.indexOf('Run')
        return draw()
      }
      vm?.reset()
      if (s.step) for (let j = 0; j < i; j++) vm?.run(rows[j].bits, true)
      time = s.step ? i : 0
      bits = rows[i].bits
      const { want, got } = rows[i]
      failures.clear()
      let physical
      try {
        if (s.panel) physical = physicalPanel(s, d)
      } catch {}
      if (got !== undefined)
        s.outs.forEach((k, j) => {
          if (bitAt(want, j) !== bitAt(got, j)) {
            const name = physical ? physical.cells[panelFor(s, ...s.panel).cells.indexOf(k)] : k
            if (d.ports[name]) failures.add(key(d.ports[name]))
            else for (const v of board.lamps) if (v.exportAs === name) failures.add(key(v))
          }
        })
      truth()
      draw()
    },
    probes,
    keep ? selectedSample : undefined,
  )
  on('closeTrace', () => {
    closeTrace()
    draw()
  })
  if ($('faultLink')) on('faultLink', () => $('findLoop').click())
  for (const el of $('drawer').querySelectorAll('[data-probe]'))
    el.onclick = () => {
      probes.splice(+el.dataset.probe, 1)
      showTrace(report(), true)
    }
}
function queueTrace() {
  if ($('drawer').hidden) return
  clearTimeout(refresh)
  $('result').textContent = 'Checking…'
  refresh = setTimeout(() => showTrace(report()), 160)
}
on('timeline', () => {
  if ($('drawer').hidden) showTrace(report())
  else {
    closeTrace()
    draw()
  }
})
$('grip').onpointerdown = (e) => {
  const el = $('grip')
  el.setPointerCapture(e.pointerId)
  el.onpointermove = (f) => {
    const drawer = $('drawer')
    drawer.style.height = drawer.getBoundingClientRect().bottom - f.clientY + 'px'
    drawer.style.setProperty('--trace-height', drawer.offsetHeight + 'px')
  }
  el.onlostpointercapture = () => {
    el.onpointermove = null
    showTrace(report(), true)
  }
}
// A chip is a solid rectangle, so a port off its edge cannot be reached.
function warnBuried() {
  const names = buried(s, d, lib)
  if (names.length)
    notice(
      names.join(', ') +
        (names.length > 1 ? ' are' : ' is') +
        " not on the edge of this design, so nothing outside the chip can connect to " +
        (names.length > 1 ? 'them' : 'it') +
        '. Move ' +
        (names.length > 1 ? 'them' : 'it') +
        ' to the edge.',
    )
}
on('test', () => {
  if (s.sandbox)
    return notice('The sandbox has no tests. Drag a design to the parts sidebar on the levels screen to use it.')
  const result = report()
  $('verdict').textContent = ''
  if (result.error) return showTrace(result)
  // Each pass keeps a read-only copy of the solution with its stats.
  let stats = readonly?.stats
  if (!readonly) {
    solution.design = d
    stats = recordPass(db, s, solution, result).stats
  }
  sidebar()
  notice()
  showTrace(result)
  $('verdict').textContent = '✓ ' + s.name + ' complete · ' + describe(stats)
  if (!s.program) warnBuried()
  const next = ready(wins(db), s.id)[0]
  if (next) {
    $('verdict').innerHTML +=
      ' <button data-level="' + next.id + '">Next · ' + next.name + ' →</button>'
    bindLevels($('verdict'))
  }
  save()
})
function missionHeader() {
  const needs = missing(s, wins(db))
  const reached = wins(db)[s.id]
  return ` <h1>${s.title}</h1><p>${s.desc.replaceAll('\n', '</p><p>')}</p>${needs.length && !reached ? `<p class="requires">Suggested first · ${needs.map((k) => `<button data-level="${k}">${byId[k].name}</button>`).join(' ')}</p>` : ''}<div id="truth"></div>${s.panel ? '<div id="lampTools"></div>' : ''}<div id="printed" hidden><div class="row"><span class="label">Printed</span><span class="spacer"></span><small></small><button title="Type into Key0–6 and Press">Type</button></div><pre></pre></div>
 <details><summary>${icon('lightbulb')}Show hint<span class="spacer"></span>${icon('chevron-down')}</summary><p>${s.hint}</p></details>`
}
function bindLevels(root) {
  for (const el of root.querySelectorAll('[data-level]')) el.onclick = () => load(el.dataset.level)
  const typer = root.querySelector('#printed button')
  if (typer)
    typer.onclick = () => {
      typing = !typing
      typer.blur()
      showPrinted()
    }
  showPrinted()
}
function course() {
  stopClock()
  hideMenu()
  atlas(db, s, load, save, () => {
    // The open solution may have been deleted on the levels screen.
    if (!readonly && !(db.solutions[s.id] ?? []).includes(solution)) load(db.at)
    else sidebar()
  })
}
on('course', course)
on('brand', course)
on(
  'help',
  () =>
    modal(
      'Workbench controls',
      `
<p>Click a switch to toggle it. Drag parts to move them; press W for the Wire tool to draw and erase wires. Wires join inputs and outputs they touch.</p>
<p>Box-select on empty space. Shift adds or removes items. Drag the blue + handle to repeat. Hold Shift to vary gaps or type a count. Alt-drag duplicates. Select a lamp and pull its corners to resize its area.</p>
<p>Press W for the Wire tool. Drag any way to draw straight wires from the brush centred on the pointer: 1–9 set how many, Shift+1–9 how far apart, and R and Shift+R turn the brush through upright, diagonal and flat. Each lane starts on its brush tile: on a wire's end it carries the wire on or turns it, and on the middle of a wire it branches off. A diagonal brush turns a bundle with its lanes nested. Right-drag erases along the same lanes, cutting only links that run along them, so it can take one leg off a T; a right-click erases the tiles under the brush. Esc returns to Select, where right-click probes a signal. Double-click to inspect a chip. Space-drag pans and scrolling zooms.</p>
<p>Found something wrong? Press the record button at the top, show the problem, and press it again to save a file to attach to your report.</p>
<p>The timeline follows your edits. Run tests to save a passing design. Open Settings to change keys and themes.</p><button id="showSettings" class="primary">Keyboard settings</button>`,
    ) || on('showSettings', settings),
)
on('array', () => {
  let part
  if (stamp) part = place(empty(), stamp.part, { ...stamp, x: 0, y: 0 })
  else if (selection.size) part = layerPatch(selection, false).part
  else part = clipboard
  if (!part || !Number.isFinite(layout(s, part, lib).shape.w))
    return notice('Choose a chip or select circuitry, then click Array.')
  const view = layout(s, part, lib)
  const f = view.shape
  const gapX = view.extent.w - f.w,
    gapY = view.extent.h - f.h
  modal(
    'Repeat circuitry',
    `<p>Each copy is ${f.w} × ${f.h} tiles. With zero gap, facing input and output pins on touching chip edges connect. Place the array as a single stamp.</p>
 <div class="repeatFields">${['Columns', 'Rows', 'Column gap', 'Row gap'].map((name, i) => `<label>${name}<input type="number" id="repeat${i}" min="${i < 2 ? 1 : 0}" max="128" value="${[1, 4, Math.min(128, gapX), Math.min(128, gapY)][i]}"></label>`).join('')}</div>
 <p id="extent"></p><button id="buildArray" class="primary">Preview array</button>`,
  )
  const fields = [0, 1, 2, 3].map((i) => $('repeat' + i))
  const values = () => fields.map((el) => +el.value)
  function extent() {
    const [x, y, a, b] = values()
    const valid = fields.every((el) => el.value && el.checkValidity()) && x * y <= 4096
    $('buildArray').disabled = !valid
    $('extent').textContent = valid
      ? x * y + ' copies · ' + (x * f.w + (x - 1) * a) + ' × ' + (y * f.h + (y - 1) * b) + ' tiles'
      : 'Use whole tile counts and up to 4,096 copies.'
  }
  fields.forEach((el) => (el.oninput = extent))
  extent()
  on('buildArray', () => {
    const array = repeatPart(s, part, lib, ...values())
    let shape
    try {
      shape = layout(s, array, lib).shape
    } catch (e) {
      $('extent').textContent = e.message
      return
    }
    dialog.close()
    resetTool('place')
    stamp = { part: center(array, shape), r: 0, flip: false }
    if (hover) placement(hover)
    draw()
  })
})
function single(type) {
  return { ...empty(), nodes: [{ id: 'g1', type, x: 0, y: 0 }] }
}
function resetTool(t) {
  repeatCount = ''
  focusPath = null
  hideMenu()
  tool = t
  areaLamp = null
  drag = stamp = marquee = preview = null
  selection.clear()
}
function choose(t) {
  resetTool(t)
  draw()
}
function add(type) {
  db.recent = [type, ...db.recent.filter((t) => t !== type)].slice(0, 6)
  if (!Object.hasOwn(lib, type) && !baseTypes.includes(type)) return
  resetTool('place')
  stamp = { part: single(type), type, r: 0, flip: false, sticky: true }
  if (hover) placement(hover)
  draw()
}
// The last layout made for a design about to be committed, so a drop that
// already laid out its result does not do it twice.
let laid = null
function update(visualOnly = false) {
  // A sandbox design carries its own pins, which undo can change.
  if (s.sandbox && d.pins !== s.pins) s = { ...specOf(byId[db.at], d), pins: d.pins }
  queueTrace()
  $('verdict').textContent = ''
  board = laid?.d === d ? laid.board : relayout(board, s, d, lib)
  laid = null
  d.wires = board.wires
  if (d.lampGrid === 'nested') d.lampError = board.lampError
  if (visualOnly) {
    save()
    draw()
    return
  }
  setupLamps()
  loop = []
  $('viewTools').hidden = !board.lamps.length
  if (!board.lamps.length) display = false
  notice()
  vm = null
  time = 0
  try {
    vm = compile(s, d, lib, false)
  } catch (e) {
    if (/feedback loop|wire loop/i.test(e.message)) loop = traceFeedback(board)
    if (!loop.length) notice(e.message)
  }
  $('fault').hidden = !loop.length
  stats()
  save()
  truth()
  draw()
}
// Counting reads every tile outside chips, so it waits until the stats are open.
$('statistics').ontoggle = () => stats()
function stats() {
  if (!$('statistics').open) return
  const n = tally(board)
  $('stats').innerHTML = [
    ['Occupied tiles', n.tiles],
    ['Lamps', board.lamps.length],
    ['Wire tiles', n.wires],
    ['Bridges', n.bridges],
    ['NOT gates', n.nots],
    ['Stored bits', n.delays],
    ['Compiled depth', vm?.depth ?? '—'],
  ]
    .map(([name, n]) => '<div><span>' + name + '</span><strong>' + n + '</strong></div>')
    .join('')
}
// The tool each edit was made with, so undo and redo return to it.
const madeWith = new WeakMap()
// What an edit changed, for a recording: wire tiles one by one, and the
// whole design when anything else changed.
function edit(kind, before, after) {
  if (!recording) return
  const tiles = [...changes(before.tiles, after.tiles)].map(([x, y]) => [x, y, before.tiles.at(x, y) ?? 0, after.tiles.at(x, y) ?? 0])
  const other = before.nodes !== after.nodes || before.ports !== after.ports || before.lamps !== after.lamps
  record({ e: kind, tiles, ...(other ? { design: after } : {}) })
}
function commit(next, visualOnly = false) {
  edit('commit', d, next)
  const copied = !!readonly
  if (readonly) {
    solution = addSolution(db, s, next, readonly.name + ' copy')
    readonly = null
  }
  madeWith.set(next, ['wire', 'pick', 'pan'].includes(tool) ? tool : 'select')
  undo.push(d)
  if (undo.length > 80) undo.shift()
  redo = []
  d = next
  selection.clear()
  drag = preview = marquee = null
  update(visualOnly)
  if (copied) notice('Editing made a new solution, ' + solution.name + '. The passing copy is unchanged.')
}
function historyMove(a, b) {
  if (!a.length) return
  // Undo returns to the tool of the edit it reverses, redo to the one it repeats.
  resetTool(madeWith.get(a === undo ? d : a.at(-1)) || 'select')
  b.push(d)
  edit(a === undo ? 'undo' : 'redo', d, a.at(-1))
  d = a.pop()
  update()
}
on('undo', () => historyMove(undo, redo))
on('redo', () => historyMove(redo, undo))
function fit() {
  if (!board) return
  fitRegion(board.extent)
}
function fitRegion(f, maxSize = pitch, inspecting = false) {
  const reserve = inspecting ? Math.min(canvas.clientWidth * 0.4, 250) : 0
  cx = (f.left + f.right) / 2
  cy = (f.top + f.bottom) / 2
  size = Math.min(
    maxSize,
    (canvas.clientWidth - 16 - reserve) / (f.w + 3),
    Math.max(60, canvas.clientHeight - (inspecting ? 170 : 100)) / (f.h + 2),
  )
  cx += reserve / (2 * size)
  if (inspecting) cy -= 23 / size
  draw()
}
function mouse(e) {
  const r = canvas.getBoundingClientRect()
  return point(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
}
function exact(e) {
  const p = mouse(e)
  return point(cx + p.x / size, cy + p.y / size)
}
function tile(e) {
  const p = exact(e)
  return point(Math.round(p.x), Math.round(p.y))
}
function scale(z, p = point(0, 0)) {
  z = Math.min(150, Math.max(0.015, z))
  cx += p.x * (1 / size - 1 / z)
  cy += p.y * (1 / size - 1 / z)
  size = z
  draw()
}
on('zone', () => {
  if (tool === 'zone') return choose('select')
  const selected = board.lamps.filter((v) => !v.inside && selection.has(key(v)))
  resetTool('zone')
  display = false
  if (selected.length === 1) areaLamp = selected[0]
  draw()
})
function assignArea(area) {
  if (!containsLamp(area, areaLamp)) {
    notice('Include the lamp tile in the rectangle. The previous area is unchanged.')
    return draw()
  }
  const next = setLampArea(d, areaLamp, area)
  areaLamp = null
  commit(next, true)
}
on('clearArea', () => {
  if (areaLamp) assignArea(bounds([areaLamp]))
})
on('display', () => {
  notice()
  if (tool === 'zone') resetTool('select')
  display = !display
  draw()
})
on('findLoop', () => fitRegion(bounds(loop), 100))
on('fit', fit)
on('minus', () => scale(size / 1.25))
on('plus', () => scale(size * 1.25))
on('zoom', () => scale(pitch))
canvas.onwheel = (e) => {
  e.preventDefault()
  scale(size * Math.exp(-Math.max(-1, Math.min(1, e.deltaY * 0.002))), mouse(e))
  hover = tile(e)
  cursor = exact(e)
}
for (const t of ['pan', 'select', 'wire', 'pick']) on(t, () => choose(t))
for (const el of document.querySelectorAll('[data-width]'))
  el.onclick = () => {
    width = +el.dataset.width
    $('lanes').value = width
    if (tool !== 'wire') choose('wire')
    else draw()
  }
function detail(v) {
  if (!v) return ''
  const label = v.inside ? lib[d.nodes.find((n) => n.id === v.owner).type].name + ' / ' : ''
  if (v.kind === 'fill') return label.slice(0, -3)
  if ((v.mask | v.internal) & bridge)
    return (
      label + 'Bridge · horizontal ' + Number(value(v, vm)) + ' · vertical ' + Number(value(v, vm, true))
    )
  if (v.lamp && s.panel && (!v.inside || v.exportAs)) {
    try {
      const pos = physicalPanel(s, d).cells.indexOf(v.exportAs || v.name)
      if (pos >= 0) return lampLabel(...s.panel, pos) + ' = ' + Number(value(v, vm))
    } catch {
      /* Unaligned displays still show the electrical reading. */
    }
  }
  if (v.kind === 'port' && v.source && !v.inside && tool === 'select')
    return v.name + ' · Click to toggle · Drag the center to move or an edge to wire'
  return (
    label +
    (v.lamp ? (v.name ? 'Lamp ' + v.name : 'Probe lamp') : v.name || v.type || 'Wire') +
    ' = ' +
    Number(value(v, vm))
  )
}
// Many events can ask for a redraw in one frame; paint once, just before
// the browser shows it.
let frame = 0
function draw() {
  if (!frame) frame = requestAnimationFrame(redraw)
}
function redraw() {
  frame = 0
  if (!board) return
  vm?.run(bits)
  const guide =
    s.id === 'or' &&
    !drag &&
    (tool === 'select' || tool === 'wire') &&
    d.tiles.get('0,-2') === 5 &&
    equal(d.ports.B, point(0, 2)) &&
    !d.tiles.get('0,2') &&
    !board.cells.has('0,0')
  const brush = tool === 'wire' && cursor && !drag ? brushCells() : null
  const areaPreview = drag?.zone && hover ? bounds([drag.zone, hover]) : null
  const invalidArea = areaPreview && !containsLamp(areaPreview, areaLamp)
  const dragging = (drag?.stretch || (drag?.part && !drag.copying)) && drag.moved,
    stretching = drag?.stretch && dragging && !drag.cut
  // A lifted part is drawn only where it would land, not also at its source.
  let lifted = null
  if (dragging && drag.part && drag.rest) {
    try {
      lifted = drag.restView ||= relayout(board, s, drag.rest, lib)
    } catch {
      lifted = null
    }
  }
  if (recording) {
    // What the player saw: the settings, the brush, and any preview.
    record({ e: 'state', tool, width, spacing, angle: strokeAngle, ...(drag?.stroke || drag?.wipe ? { end: strokeEnd } : {}) })
    record({ e: 'brush', cells: brush ? brush.map((q) => [q.x, q.y]) : null })
    record({
      e: 'preview',
      cells: preview?.cells?.slice(0, 400).map((q) => q && [q.x, q.y]),
      message: preview?.message,
      error: preview?.error,
      conflicts: preview?.conflicts?.map((q) => [q.x, q.y]),
    })
  }
  $('record').classList.toggle('recording', !!recording)
  render(canvas, {
    board: (stretching && drag.view) || ((drag?.stroke || drag?.wipe) && preview?.view) || lifted || board,
    gpu,
    stamp: bits + ':' + time,
    vm,
    cx,
    cy,
    size,
    hover,
    hoverZone: -1,
    brush,
    preview,
    selection: dragging ? null : selection,
    marquee,
    guide,
    loop,
    display,
    failures,
    handles: dragging ? [] : handles(),
    box: selection.size && !dragging ? selectionBounds() : null,
    bank: null,
    areaTool: tool === 'zone' || !!currentLamp(),
    areaLamp: areaLamp || currentLamp(),
    areaPreview,
    invalidArea,
  })
  $('zone').setAttribute('aria-pressed', String(tool === 'zone'))
  $('clearArea').hidden = !areaLamp
  $('display').setAttribute('aria-pressed', String(display))
  if (loop.length && !animation && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    animation = setTimeout(() => {
      animation = null
      if (loop.length && !dialog.open) draw()
      else if (loop.length) dialog.addEventListener('close', draw, { once: true })
    }, 65)
  }
  $('wireTools').hidden = tool !== 'wire'
  controls()
  $('actions').hidden = !(selection.size || stamp) || !!drag
  $('filter').hidden = tool !== 'select'
  inspector()
  overview()
  canvas.dataset.tool = tool
  for (const t of ['pan', 'select', 'wire', 'pick'])
    $(t).classList.toggle('active', tool === t)
  for (const el of document.querySelectorAll('[data-width]'))
    el.classList.toggle('active', +el.dataset.width === width)
  for (const el of document.querySelectorAll('[data-type]'))
    el.classList.toggle('active', stamp?.type === el.dataset.type)
  $('zoom').textContent = +((size / pitch) * 100).toPrecision(3) + '%'
  $('time').innerHTML = icon('clock-3') + ' T = ' + time
  $('undo').disabled = !undo.length
  $('redo').disabled = !redo.length
  $('remove').disabled = $('copy').disabled = !selection.size
  $('mirror').disabled = !selection.size && !stamp
  $('rotate').disabled = $('mirror').disabled
  const f = board.shape
  // Coordinates match the design file, so a tile or box can be named exactly.
  const sel = selection.size ? selectionBounds() : null
  $('count').textContent =
    (hover ? 'x ' + hover.x + ', y ' + hover.y + ' · ' : '') +
    (sel
      ? 'selected ' +
        (sel.w * sel.h > 1 ? sel.left + ',' + sel.top + ' to ' + sel.right + ',' + sel.bottom : sel.left + ',' + sel.top) +
        ' · '
      : '') +
    f.w +
    ' × ' +
    f.h +
    ' · ' +
    board.cells.size +
    ' tiles'
  const msg =
    preview?.error ||
    preview?.message ||
    (tool === 'zone'
      ? areaPreview
        ? (invalidArea ? 'Include the lamp tile · ' : 'Lamp area · ') +
          areaPreview.w +
          ' × ' +
          areaPreview.h
        : areaLamp
          ? 'Drag a rectangle around the lamp · Delete resets to one tile'
          : 'Click a lamp, then drag around it · Esc exits'
      : '') ||
    (tool === 'wire' && !drag ? wireGuide() : '') ||
    (hover && detail(board.cells.get(key(hover)))) ||
    (selection.size
      ? selection.size + ' tiles selected · Drag to move'
      : {
          pan: 'Drag to pan',
          select: 'Drag to move · Click a switch to flip it · W draws and erases wires',
          wire: wireGuide(),
          place: stamp?.sticky
            ? 'Click to place · Esc to stop · R rotate · X mirror'
            : 'Click to place · R rotate · X mirror · Shift repeat',
          pick: 'Click a tile to pick it up',
        }[tool])
  $('guide').textContent = msg
  $('guide').style.color = invalidArea || preview?.error ? '#c54126' : ''
}
function placement(p) {
  const item = stamp || drag
  const t = { ...p, r: item.r, flip: item.flip }
  const base = item.rest || d
  // Lay the part out once per turn and mirror, then shift it to the pointer.
  const turn = item.r + ':' + item.flip
  if (item.ghostAt?.turn !== turn)
    item.ghostAt = { turn, board: layout(s, place(empty(), item.part, { x: 0, y: 0, r: item.r, flip: item.flip }), lib) }
  const ghost = item.ghostAt.board
  const move = (b) => ({
    ...b,
    left: b.left + p.x,
    right: b.right + p.x,
    top: b.top + p.y,
    bottom: b.bottom + p.y,
  })
  const cells = [...ghost.cells.values()].map((c) => ({
    ...c,
    x: c.x + p.x,
    y: c.y + p.y,
    ...(c.area && { area: move(c.area) }),
  }))
  // Chips go along whole, drawn from their own tiles.
  const chips = ghost.cells.regions().map((R) => ({ e: R.e, x: R.x + p.x, y: R.y + p.y, box: move(R.box) }))
  preview = { cells, chips, ghost: true, frames: ghost.frames.map(move) }
  // A move that may change connections only has to fit where it lands, so
  // check those tiles and lay out the whole board once, on drop.
  if (item === stamp || item.copying || item.free) {
    const rest = item.rest && item.rest !== d ? (item.restView ||= relayout(board, s, item.rest, lib)) : board
    preview.error = clash(rest, cells, chips) || undefined
    preview.make = () => place(base, item.part, t)
    return
  }
  try {
    const next = place(base, item.part, t)
    const from = base === d ? board : (item.restView ||= relayout(board, s, base, lib))
    const candidate = relayout(from, s, next, lib)
    preview.cells = cells.map((v) => candidate.cells.get(key(v)))
    preview.next = next
    // A plain move never changes a connection. Holding Ctrl allows it.
    if (item === drag && !item.copying && !item.free) {
      const names = new Set(differences(board.wires, candidate.wires))
      if (names.size) {
        const labels = touching(candidate, names).map(terminalLabel)
        preview.error =
          'Here this would change what ' +
          [...new Set(labels)].slice(0, 4).join(', ') +
          ' connects to · release Shift to change connections'
      }
    }
  } catch (e) {
    preview.error = e.message
  }
}
function center(part, p) {
  return place(empty(), part, { x: -p.x, y: -p.y })
}
function copy() {
  if (!selection.size) return
  const { part } = layerPatch(selection, false)
  const f = layout(s, part, lib).shape
  if (!Number.isFinite(f.x)) return notice('Level terminals cannot be copied.')
  clipboard = center(part, f)
  notice('Copied · Ctrl V to place')
}
function paste() {
  if (!clipboard) return
  resetTool('place')
  stamp = { part: clipboard, r: 0, flip: false }
  notice()
  if (hover) placement(hover)
  draw()
}
function orient(flip, vertical = false) {
  if (stamp) {
    if (flip) {
      stamp.flip = !stamp.flip
      stamp.r = ((vertical ? 6 : 4) - stamp.r) % 4
    } else stamp.r = (stamp.r + 1) % 4
    if (hover) placement(hover)
    draw()
    return
  }
  if (!selection.size) return
  const { part, rest, chosen } = layerPatch(selection)
  const pivot = bounds([...chosen].map(unpack))
  drag = { part: center(part, pivot), rest, r: flip ? (vertical ? 2 : 0) : 1, flip }
  placement(pivot)
  drag = null
  finishPlacement(false, true)
}
on('copy', copy)
on('rotate', () => orient(false))
on('mirror', () => orient(true))
on('remove', removeSelection)
function removeSelection() {
  if (!selection.size) return
  const { rest } = layerPatch(selection, false)
  commit(rest)
}
function finishPlacement(repeat, select = false) {
  notice()
  if (!preview) return
  let { error, cells, next, make } = preview
  preview = null
  if (!error && !next && make)
    try {
      next = make()
      laid = { d: next, board: relayout(board, s, next, lib) }
    } catch (e) {
      error = e.message
    }
  if (error) {
    notice(error)
    draw()
    return
  }
  if (!repeat) resetTool('select')
  commit(next)
  if (select) selection = new Set(cells.map(key))
  if (!repeat && !select) palette()
  draw()
}
// The Wire tool draws straight strokes of parallel wires from a brush
// centred on the pointer, at the angle R sets. A lane starting on a wire
// carries it on, turns it or branches from it.
function strokePreview(a, p) {
  preview = { cells: [] }
  let paths = null
  try {
    paths = stroke(board, a.f, p, width, spacing, strokeAngle, strokeEnd)
    if (!paths.length) {
      preview = null
      return
    }
    const n = paths.length - paths.filter((q) => q.extends).length
    preview.cells = paths.flat()
    preview.message =
      'Release to draw ' +
      plural(n) +
      (n > 1 ? ' · ending ' + (straight(strokeEnd) ? 'level' : angleName(strokeEnd)) + ' · R and Shift+R turn the end' : '') +
      ' · 1–9 width · Shift+1–9 spacing'
    const next = paint(d, board, paths)
    const candidate = relayout(board, s, next, lib)
    preview.next = next
    preview.ghost = true
    // The board shows the stroke's whole result, with every tile it changes
    // drawn over it, on the lanes or beside them.
    preview.view = candidate
    preview.cells = changedTiles(d, next)
      .map((q) => candidate.cells.get(key(q)))
      .filter(Boolean)
  } catch (e) {
    preview.error = e.message
    // A refused stroke still shows its lanes, drawn as if it went ahead, with
    // only the tiles at fault boxed in red.
    const lanes = e.paths ?? paths
    if (!lanes) throw e
    preview.conflicts = e.cells || []
    preview.ghost = true
    try {
      const candidate = relayout(board, s, paint(d, board, lanes), lib)
      preview.cells = lanes.flat().map((q) => candidate.cells.get(key(q)) || q)
    } catch {
      preview.cells = sketch(lanes)
    }
  }
}
// The tiles of lanes that cannot be laid out, drawn from their own arms, so a
// refused stroke still shows where its wires would go.
function sketch(paths) {
  const cells = new Map()
  for (const path of paths)
    path.forEach((p, j) => {
      // A lone tile lies along the stroke's axis, and a lane's ends reach on
      // out of it, as paint lays them.
      let mask = path.length === 1 ? (paths.axis ?? 5) : 0
      for (const q of [path[j - 1], path[j + 1]]) if (q) mask |= 1 << dirOf(p, q)
      if (path.length > 1 && j === 0) mask |= 1 << ((dirOf(p, path[1]) + 2) % 4)
      if (path.length > 1 && j === path.length - 1) mask |= 1 << dirOf(path[j - 1], p)
      const k = key(p),
        v = board.cells.get(k),
        under = v?.kind === 'wire' && !v.inside ? v.mask & 15 : 0
      const was = cells.get(k)?.mask ?? under
      cells.set(k, { x: p.x, y: p.y, kind: 'wire', mask: (was & 15) === (15 ^ mask) && (mask === 5 || mask === 10) ? 31 : (was & 15) | mask })
    })
  return [...cells.values()]
}
const dirOf = (p, q) => (q.x > p.x ? 0 : q.y > p.y ? 1 : q.x < p.x ? 2 : 3)
const plural = (n) => (n === 1 ? '1 wire' : n + ' wires')
// Where a stroke from the pointer would start: side by side in empty space,
// or on a diagonal across the wires it would take.
const isWireAt = (q) => {
  const v = board.cells.get(key(q))
  return v?.kind === 'wire' && !v.inside
}
function brushCells() {
  const cells = strokeBrush(cursor, width, spacing, strokeAngle)
  cells.angle = strokeAngle
  // Tiles that land on a wire are marked: their lanes start from it.
  cells.joins = cells.filter(isWireAt)
  // A single tile on empty ground shows the way a click puts it down.
  const [c] = cells
  if (cells.length === 1 && !board.cells.has(key(c))) {
    const mask = straight(strokeAngle) ? (strokeAngle === '-' ? 10 : 5) : axisOf(strokeAngle, spacing)
    let open = 0
    for (let i = 0; i < 4; i++)
      if (mask & (1 << i) && !board.cells.has(key(point(c.x + dirs[i].x, c.y + dirs[i].y)))) open |= 1 << i
    cells.ghost = { x: c.x, y: c.y, kind: 'wire', mask, open }
  }
  return cells
}
// The pointer to a tenth of a tile: the brush follows it that finely, since
// the nearest diagonal can change anywhere within a tile.
function brushKey(f) {
  return f ? Math.round(f.x * 10) + ',' + Math.round(f.y * 10) : ''
}
// While drawing, R turns the angle the stroke ends at. Either straight angle
// ends the lanes level, so the one along the lanes is passed over.
function turnEnd(a, by) {
  const along = cursor && Math.abs(cursor.y - drag.f.y) > Math.abs(cursor.x - drag.f.x) ? '|' : '-'
  const next = turnBrush(a, spacing, by)
  return next === along ? turnBrush(next, spacing, by) : next
}
const angleNames = {
  '|': 'upright',
  '/|': 'steep /',
  '/': '/',
  '/-': 'shallow /',
  '-': 'flat',
  '\\-': 'shallow \\',
  '\\': '\\',
  '\\|': 'steep \\',
}
const angleName = (a) => angleNames[spacing > 1 ? a : a[0]]
function wireGuide() {
  const n = plural(width) + (spacing > 1 ? ' ' + spacing + ' apart' : ''),
    angle = width > 1 ? ' · brush ' + angleName(strokeAngle) : ''
  return (
    'Drag to draw ' +
    n +
    angle +
    ' · drag any way, or click to put down the brush · R and Shift+R turn it · 1–9 width · Shift+1–9 spacing · Esc returns to Select'
  )
}
function selectionAt(p) {
  const v = board.cells.get(key(p))
  if (!v) return new Set()
  if (!v.owner) return new Set([key(p)])
  return new Set(ownedBy(board, v.owner).map(key))
}
// A click toggles an input switch, or turns a Low part High and back.
const constant = (v) => v?.kind === 'gate' && !v.inside && (v.type === '0' || v.type === '1')
const clickable = (v) => (v?.kind === 'port' && v.source && !v.inside) || constant(v)
function inspectClick(p) {
  const v = board.cells.get(key(p))
  if (constant(v)) {
    commit({ ...d, nodes: d.nodes.map((n) => (n.id === v.owner ? { ...n, type: v.type === '0' ? '1' : '0' } : n)) })
  } else if (v?.kind === 'port' && !v.inside && v.source) {
    if (!$('drawer').hidden) closeTrace()
    const index = s.ins.indexOf(v.name)
    bits = s.ins.length > 32 ? BigInt(bits) ^ (1n << BigInt(index)) : bits ^ (1 << index)
    truth()
  } else if (v?.kind === 'wire' && !v.inside && (v.mask & 15) === 15) {
    const next = { ...d, tiles: d.tiles.copy() }
    next.tiles.set(key(p), next.tiles.get(key(p)) ^ bridge)
    commit(next)
  }
}
// In the Wire tool a right-drag erases with the same lanes a stroke would
// draw, cutting only the links that run along them.
function wipePreview(a, p) {
  const lanes = reach(a.f, p, width, spacing, strokeAngle, strokeEnd)
  const next = cut(d, lanes)
  const changed = changedTiles(d, next)
  a.next = changed.length ? next : null
  // Every tile the erase covers is boxed, whether or not it holds wire, and
  // so is every tile beside it that loses an arm. Each lane is a line
  // through its squares, and the other arms that go are drawn too.
  const boxed = new Map([...lanes.flat(), ...changed].map((q) => [key(q), q]))
  const cuts = changed.map((q) => {
    const k = key(q)
    return { x: q.x, y: q.y, arms: (d.tiles.get(k) ?? 0) & 15 & ~((next.tiles.get(k) ?? 0) & 15) }
  })
  preview = {
    cells: [],
    view: changed.length ? relayout(board, s, next, lib) : null,
    conflicts: [...boxed.values()],
    cuts,
    // Each lane is drawn as a line through all its squares, erased or not.
    lines: lanes.click ? [] : lanes.map((q) => [q[0], q.at(-1)]),
    message:
      (changed.length ? 'Release to erase · ' + changed.length + ' wire tiles change' : 'Nothing to erase here') +
      (width > 1 ? ' · ending ' + (straight(strokeEnd) ? 'level' : angleName(strokeEnd)) + ' · R and Shift+R turn the end' : ''),
  }
}
// The tiles whose wire differs between two designs.
function changedTiles(a, b) {
  const keys = new Set([...a.tiles.cells(), ...b.tiles.cells()].map(([x, y]) => x + ',' + y))
  return [...keys].filter((k) => a.tiles.get(k) !== b.tiles.get(k)).map(unpack)
}
canvas.ondragover = (e) => {
  e.preventDefault()
  if (stamp) {
    hover = tile(e)
    placement(hover)
    draw()
  }
}
canvas.ondrop = (e) => {
  e.preventDefault()
  if (stamp) {
    placement(tile(e))
    finishPlacement(false)
    if (stamp) choose('select')
  }
}

const basics = { NOT: 'NOT', DIODE: 'Diode', DELAY: 'Delay', 0: 'Low', 1: 'High', LAMP: 'Lamp' }
const baseTypes = ['NOT', 'DIODE', 'DELAY', '0', '1', 'LAMP']
const nameOf = (t) => lib[t]?.name || basics[t]
// The sidebar shows the basic parts and only the chips you put there.
const titleOf = (t) => (lib[t] ? label(db, t) : basics[t])
function matches(q) {
  // A level offers only the basic parts it and the levels before it introduce.
  const open = partsOf(s)
  return [...baseTypes.filter((t) => !open || open.has(t)), ...db.sidebar.filter((t) => lib[t])].filter((t) =>
    (titleOf(t) + ' ' + (byId[lib[t]?.source]?.title || '')).toLowerCase().includes(q.toLowerCase()),
  )
}
function previewChip(el, t) {
  try {
    miniature(el, lib[t] ? blueprint(lib[t], lib) : layout(s, single(t), lib))
  } catch {}
}
function palette() {
  const a = matches($('search').value),
    groups = {}
  const closed = new Set(
    [...$('parts').querySelectorAll('details:not([open]) summary')].map((el) => el.textContent),
  )
  for (const [group, items] of [
    ['Favorites', db.favorites],
    ['Recent', db.recent],
  ]) {
    const list = items.filter((t) => a.includes(t))
    if (list.length) groups[group] = list
  }
  for (const t of a) (groups[lib[t] ? category(lib[t].source) : 'Basics'] ??= []).push(t)
  $('parts').innerHTML =
    Object.entries(groups)
      .map(
        ([group, items]) =>
          `<details open><summary>${group}</summary><div class="tiles">${items
            .map((t) => {
              const i = db.favorites.indexOf(t)
              return `<div class="tile"><button data-type="${t}" draggable="true" title="${lib[t]?.untested ? 'Untested: this design had not passed when it was added' : ''}"><canvas></canvas>${lib[t]?.untested ? '⚠ ' : ''}${titleOf(t)}</button><button class="fav ${i < 0 ? '' : 'chosen'}" title="Toggle favorite" data-fav="${t}">${i < 0 ? '☆' : i < 9 ? i + 1 : '★'}</button></div>`
            })
            .join('')}</div></details>`,
      )
      .join('') ||
    (partsOf(s)?.size === 0 && !$('search').value && !db.sidebar.length
      ? '<p>No parts yet: this level needs only wires.</p>'
      : '<p>No matching chips</p>')
  for (const el of $('parts').querySelectorAll('details')) {
    el.ontoggle = () => {
      if (el.open)
        for (const b of el.querySelectorAll('[data-type]'))
          previewChip(b.querySelector('canvas'), b.dataset.type)
    }
    if (!$('search').value && closed.has(el.querySelector('summary').textContent)) el.open = false
  }
  for (const el of $('parts').querySelectorAll('[data-fav]'))
    el.onclick = () => {
      const t = el.dataset.fav
      db.favorites = db.favorites.includes(t)
        ? db.favorites.filter((k) => k !== t)
        : [...db.favorites, t]
      save()
      palette()
    }
  for (const el of $('parts').querySelectorAll('[data-type]')) {
    const t = el.dataset.type
    previewChip(el.querySelector('canvas'), t)
    // Clicking the component on the cursor again puts it away.
    el.onclick = () => {
      if (stamp?.sticky && stamp.type === t) choose('select')
      else add(t)
      $('tip').hidden = true
    }
    // A drag places one part and cancels if it does not fit. A click keeps
    // the part on the cursor until Escape or another tool.
    el.ondragstart = (e) => {
      add(t)
      stamp.sticky = false
      stamp.dragged = true
      e.dataTransfer.setData('text/plain', t)
    }
    el.ondragend = () => {
      if (stamp?.dragged) choose('select')
    }
    el.onmouseenter = () => {
      const tip = $('tip'),
        c = lib[t],
        f = c?.shape || { w: 1, h: 1 }
      tip.hidden = false
      tip.innerHTML =
        '<strong>' +
        nameOf(t) +
        '</strong><canvas></canvas><small>' +
        f.w +
        ' × ' +
        f.h +
        ' tiles' +
        (c ? ' · ' + c.ins.length + ' in / ' + c.outs.length + ' out' : '') +
        '</small><p>' +
        (byId[c?.source]?.desc ||
          {
            NOT: 'Inverts a signal.',
            DIODE: 'Passes a signal one way, from its back to its front. Signals joined at the front never flow back.',
            DELAY: 'Stores a signal for one tick.',
            0: 'Constant zero.',
            1: 'Constant one.',
            LAMP: 'Observe a signal without interrupting the wire.',
          }[t] ||
          'Custom design') +
        '</p>'
      previewChip(tip.querySelector('canvas'), t)
      tip.style.left = $('parts').getBoundingClientRect().right + 20 + 'px'
      tip.style.top =
        Math.max(4, Math.min(innerHeight - tip.offsetHeight - 6, el.getBoundingClientRect().top)) + 'px'
    }
    el.onmouseleave = () => ($('tip').hidden = true)
  }
}
$('search').oninput = palette
$('search').onkeydown = (e) => {
  if (e.key === 'Enter') {
    const t = matches(e.target.value)[0]
    if (t) add(t)
    e.target.blur()
  }
}
function hideMenu() {
  $('popover').hidden = $('tip').hidden = true
}
function pop(x, y, html) {
  const el = $('popover')
  el.onclick = null
  el.innerHTML = html
  el.hidden = false
  el.style.left = Math.max(4, Math.min(innerWidth - el.offsetWidth - 5, x)) + 'px'
  el.style.top = Math.max(4, Math.min(innerHeight - el.offsetHeight - 5, y)) + 'px'
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#popover')) hideMenu()
})
function picker() {
  const r = canvas.getBoundingClientRect()
  const pos = screenPoint(hover || point(cx, cy))
  pop(
    Math.min(innerWidth - 250, r.x + pos.x),
    Math.min(innerHeight - 320, r.y + pos.y),
    '<input id="query" placeholder="Find a component"><div id="found"></div>',
  )

  const input = $('query')
  let cursor = 0
  function results() {
    const list = matches(input.value).slice(0, 7)
    $('found').innerHTML = list
      .map(
        (t, i) =>
          '<button class="' +
          (i === cursor ? 'active' : '') +
          '" data-add="' +
          t +
          '">' +
          nameOf(t) +
          '</button>',
      )
      .join('')
    for (const b of $('found').children) b.onclick = () => add(b.dataset.add)
  }
  input.oninput = () => {
    cursor = 0
    results()
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') $('found').children[cursor]?.click()
    if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      cursor = Math.max(
        0,
        Math.min($('found').childElementCount - 1, cursor + (e.key === 'ArrowUp' ? -1 : 1)),
      )
      results()
    }
  }
  results()
  input.focus()
}
function probe(k, vertical = false) {
  if (!probes.some((p) => p.k === k && p.vertical === vertical))
    probes.push({ k, vertical, label: k + (vertical ? ' V' : '') })
  showTrace(report())
}
canvas.oncontextmenu = (e) => e.preventDefault()
function menu(e) {
  const p = tile(e),
    k = key(p),
    v = board.cells.get(k)
  if (v && !selection.has(k)) selection = selectionAt(p)
  draw()
  pop(
    e.clientX,
    e.clientY,
    (v
      ? '<button id="watch">Add to timeline</button>' +
        ((v.mask | v.internal) & bridge ? '<button id="vertical">Probe vertical lane</button>' : '') +
        '<button id="focus">Inspect</button><button data-do="duplicate">Duplicate</button><button data-do="remove">Delete</button>'
      : '') +
      '<button id="pasteHere">Paste</button><button data-do="fit">Fit circuit</button>',
  )
  if (v) {
    on('watch', () => probe(k))
    on('focus', () => inspect(v))
  }
  if ($('vertical')) on('vertical', () => probe(k, true))
  on('pasteHere', () => {
    hover = p
    paste()
  })
  for (const b of $('popover').querySelectorAll('[data-do]')) b.onclick = () => $(b.dataset.do).click()
  $('popover').onclick = () => hideMenu()
}
function screenPoint(p) {
  return point((p.x - cx) * size + canvas.clientWidth / 2, (p.y - cy) * size + canvas.clientHeight / 2)
}
function selectionBounds() {
  return bounds([...selection].map(unpack))
}
function currentLamp() {
  const v = board.cells.get(selection.values().next().value)
  return selection.size === 1 && v?.lamp && !v.inside ? v : null
}
function corners(v) {
  const a = v.area
  return [a.left - 0.5, a.right + 0.5].flatMap((x) =>
    [a.top - 0.5, a.bottom + 0.5].map((y) => point(x, y)),
  )
}
function handles() {
  if (!selection.size || tool !== 'select') return []
  const v = currentLamp(),
    f = selectionBounds()
  return [...(v ? corners(v) : []), point(f.right + 0.5 + 14 / size, f.bottom + 0.5 + 14 / size)]
}
function lookUp(path) {
  let design = d,
    chip
  for (const id of path.split('.')) {
    const node = design?.nodes.find((n) => n.id === id)
    chip = lib[node?.type]
    design = chip?.design
  }
  return chip
}
function inspect(v) {
  const path = (v.prefix || '').split('.').filter(Boolean)
  if (!path.length) return fitRegion(bounds([v]), 100)
  let i = crumbs.length
  if (!path[i] || crumbs.some((c, j) => c.id !== path[j])) i = 0
  if (!i) crumbs = []
  const prefix = path.slice(0, i + 1).join('.')
  const chip = lookUp(prefix)
  if (!chip) return
  crumbs.push({ id: path[i], name: chip.name, cx, cy, size })
  focusPath = prefix
  fitRegion(
    bounds(insideChip(board, prefix)),
    100,
    true,
  )
  breadcrumb()
}
function breadcrumb() {
  const el = $('crumbs')
  el.hidden = !crumbs.length
  el.innerHTML = ['Back', ...crumbs.map((c) => c.name)]
    .map((k, i) => '<button data-at="' + i + '">' + k + '</button>')
    .join(' / ')
  for (const b of el.children) b.onclick = () => back(+b.dataset.at || crumbs.length - 1)
}
function back(index = crumbs.length - 1) {
  if (!crumbs[index]) return
  ;({ cx, cy, size } = crumbs[index])
  crumbs.length = index
  focusPath = crumbs.map((c) => c.id).join('.')
  breadcrumb()
  draw()
}
canvas.ondblclick = (e) => {
  const v = board.cells.get(key(tile(e)))
  if (v?.inside) {
    preview = null
    inspect(v)
  }
}
const gateCounts = new WeakMap()
function gateCount(c) {
  if (!gateCounts.has(c))
    gateCounts.set(c, tally(blueprint(c, lib)).gates)
  return gateCounts.get(c)
}
function inspector() {
  const el = $('inspectors'),
    first = board.cells.get(selection.values().next().value)
  const id = first?.owner
  const path = focusPath || (id && lookUp(id) ? id : null)
  const items = [...pinned]
  if (path && !items.includes(path)) items.push(path)
  const mode = db.format || 'binary'
  let html = items
    .map((k) => {
      const c = lookUp(k)
      if (!c) return ''
      const group = (label, names) =>
        '<small>' +
        label +
        '</small><div class="signalsList">' +
        signalGroups(names, (n) => vm?.read(k + '.' + n) || 0, mode)
          .map(([label, val]) => '<div>' + label + '<span>' + val + '</span></div>')
          .join('') +
        '</div>'
      const rev =
        Object.values(lib)
          .filter((x) => x.name === c.name)
          .indexOf(c) + 1
      const count = gateCount(c)
      return `<section><div class="row"><h3>${c.name} · r${rev}</h3><span class="spacer"></span><button data-pin="${k}" class="${pinned.includes(k) ? 'active' : ''}" title="Pin inspector">${icon('pin')}</button><button data-hide="${k}">×</button></div><small>${k} · ${c.shape.w} × ${c.shape.h} · ${count} gates · depth ${c.depth ?? '–'}</small><select data-format>${['binary', 'hex', 'unsigned', 'signed'].map((m) => '<option ' + (mode === m ? 'selected' : '') + '>' + m + '</option>').join('')}</select>${group('Inputs', c.ins)}${group('Outputs', c.outs)}<div class="row"><button data-zoom="${k}">Inspect</button>${byId[c.source] ? '<button data-level="' + c.source + '" >Open design</button>' : ''}</div></section>`
    })
    .join('')
  const lamp = currentLamp()
  if (lamp)
    html +=
      '<section><h3>Lamp · ' +
      (value(lamp, vm) ? 'HIGH' : 'LOW') +
      '</h3><small>' +
      lamp.area.w +
      ' × ' +
      lamp.area.h +
      ' tiles · Drag a corner to resize</small><input id="tint" aria-label="Lamp color" type="color" value="' +
      (lamp.tint || '#60f5bb') +
      '"></section>'
  else if (first && !path && selection.size === 1)
    html +=
      '<section><h3>' + detail(first) + '</h3><button id="watchPart">Add to timeline</button></section>'
  if (el.dataset.html === html) return
  el.dataset.html = html
  el.innerHTML = html
  bindLevels(el)
  if ($('tint'))
    $('tint').onchange = (e) => {
      const next = copyDesign(d)
      const node = next.ports[lamp.owner] || next.nodes.find((n) => n.id === lamp.owner)
      node.tint = e.target.value
      commit(next, true)
    }
  if ($('watchPart')) on('watchPart', () => probe(key(first)))
  for (const b of el.querySelectorAll('[data-pin]'))
    b.onclick = () => {
      const k = b.dataset.pin
      pinned = pinned.includes(k) ? pinned.filter((a) => a !== k) : [...pinned, k]
      draw()
    }
  for (const b of el.querySelectorAll('[data-hide]'))
    b.onclick = () => {
      pinned = pinned.filter((k) => k !== b.dataset.hide)
      focusPath = null
      selection.clear()
      draw()
    }
  for (const b of el.querySelectorAll('[data-format]'))
    b.onchange = () => {
      db.format = b.value
      save()
      draw()
    }
  for (const b of el.querySelectorAll('[data-zoom]'))
    b.onclick = () => {
      const v = insideChip(board, b.dataset.zoom)[0]
      if (v) inspect(v)
    }
}
function layerPatch(keys, ports = true) {
  const filter = $('filter').value
  if (filter === 'parts') keys = new Set([...keys].filter((k) => board.cells.get(k)?.owner))
  if (filter !== 'wires') return patch(d, board, keys, ports)
  // Select only the wire tiles.
  const cells = {
    get(k) {
      const v = board.cells.get(k)
      return v && { ...v, inside: false, kind: 'wire', owner: null }
    },
  }
  return patch(d, { cells }, new Set([...keys].filter((k) => d.tiles.has(k))), false)
}
function offsetSelection(dx, dy, copy) {
  if (!selection.size) return
  const { part, rest } = layerPatch(selection, !copy)
  if (!part.nodes.length && !part.tiles.size && !Object.keys(part.ports).length)
    return notice('Level terminals are unique.')
  drag = { part, rest: copy ? d : rest, copying: copy }
  placement(point(dx, dy))
  drag = null
  finishPlacement(false, true)
}
function duplicate() {
  if (!selection.size) return
  const f = selectionBounds()
  lastOffset ??= point(f.w, 0)
  offsetSelection(lastOffset.x, lastOffset.y, true)
}
on('duplicate', duplicate)
on('flipY', () => orient(true, true))
$('lanes').onchange = (e) => {
  width = Math.max(1, Math.min(128, Math.floor(+e.target.value) || 1))
  e.target.value = width
  if (tool !== 'wire') choose('wire')
  else draw()
}
$('spacing').onchange = (e) => {
  spacing = Math.max(1, Math.min(16, Math.floor(+e.target.value) || 1))
  e.target.value = spacing
  if (tool !== 'wire') choose('wire')
  else draw()
}
function repeatPreview(a, p, shift) {
  const { part, f } = a
  const dx = p.x - a.p.x,
    dy = p.y - a.p.y
  if (shift) {
    a.gapX = Math.max(0, Math.round(Math.abs(dx) / Math.max(1, (a.cols || 2) - 1)) - f.w)
    a.gapY = Math.max(0, Math.round(Math.abs(dy) / Math.max(1, (a.rows || 2) - 1)) - f.h)
  }
  const sx = f.w + a.gapX,
    sy = f.h + a.gapY
  let nx = Math.round(Math.abs(dx) / sx),
    ny = Math.round(Math.abs(dy) / sy)
  if (repeatCount) {
    if (Math.abs(dy) > Math.abs(dx)) {
      ny = +repeatCount - 1
      nx = 0
    } else {
      nx = +repeatCount - 1
      ny = 0
    }
  }
  if (nx < 0 || ny < 0 || (nx + 1) * (ny + 1) > 4096) {
    preview = { cells: [], error: 'Use 1–4096 copies.' }
    return
  }
  a.cols = nx + 1
  a.rows = ny + 1
  const full = repeatPart(s, part, lib, nx + 1, ny + 1, a.gapX, a.gapY, dx < 0 ? -1 : 1, dy < 0 ? -1 : 1)
  // Keep the source and its external tracks in place.
  full.nodes.splice(0, part.nodes.length)
  for (const k of part.tiles.keys()) full.tiles.delete(k)
  a.part = full
  placement(point(0, 0))
  a.part = part
  preview.message =
    a.cols +
    ' × ' +
    a.rows +
    ' copies · gaps ' +
    a.gapX +
    ', ' +
    a.gapY +
    ' · type a count or hold Shift for spacing'
}
function startRepeat(p) {
  const { part } = layerPatch(selection, false)
  const f = layout(s, part, lib).shape
  if (!Number.isFinite(f.w)) return notice('Select repeatable circuitry.')
  repeatCount = ''
  drag = { p, repeat: true, part, f, gapX: 0, gapY: 0 }
}
function beginMove(p, e) {
  const copying = e.altKey
  const { part, rest } = layerPatch(selection, !copying)
  if (!Number.isFinite(layout(s, part, lib).shape.x)) return
  drag = { p, part: center(part, p), rest: copying ? d : rest, copying, free: !e.shiftKey }
}
canvas.onpointerdown = (e) => {
  record({ e: 'down', at: at2(exact(e)), button: e.button, shift: e.shiftKey })
  document.activeElement?.blur()
  if (drag?.repeat) {
    canvas.setPointerCapture(e.pointerId)
    return
  }
  if (drag) return
  e.preventDefault()
  canvas.setPointerCapture(e.pointerId)
  const p = (hover = tile(e)),
    v = board.cells.get(key(p))
  notice()
  if (e.button === 3) return back()
  if (e.button === 2) {
    // In Wire a right-drag or right-click erases; elsewhere a right-click
    // opens the menu.
    if (stamp || tool === 'zone') choose('select')
    else if (tool === 'wire') {
      drag = { p, f: (cursor = exact(e)), wipe: true }
      strokeEnd = strokeAngle
      wipePreview(drag, cursor)
      draw()
    } else drag = { menu: true }
    return
  }
  if (e.button === 1 || tool === 'pan' || spaceHeld) {
    panMoved = true
    drag = { pan: mouse(e), cx, cy }
    return
  }
  if (tool === 'zone') {
    if (!areaLamp) {
      if (!v?.lamp || v.inside) return notice('Choose a lamp on this board.')
      areaLamp = v
      drag = { zone: p, selecting: true }
    } else drag = { zone: p }
  } else if (stamp) {
    placement(p)
    finishPlacement(stamp.sticky || e.shiftKey)
    return
  } else if (tool === 'pick') {
    const n = d.nodes.find((n) => n.id === v?.owner)
    if (n) add(n.type)
    else choose('select')
    return
  } else if (tool === 'wire') {
    drag = { p, f: (cursor = exact(e)), stroke: true }
    strokeEnd = strokeAngle
  } else {
    const pos = mouse(e)
    const hs = handles(),
      i = hs.findIndex((h) => Math.hypot((h.x - cx) * size - pos.x, (h.y - cy) * size - pos.y) < 10)
    if (i >= 0) {
      if (i === hs.length - 1) startRepeat(p)
      else {
        areaLamp = currentLamp()
        const q = hs[3 - i]
        drag = { zone: point(q.x + (i < 2 ? -0.5 : 0.5), q.y + (i % 2 === 0 ? -0.5 : 0.5)), resize: i }
      }
    } else if (
      !v ||
      ($('filter').value === 'parts' && !v.owner) ||
      ($('filter').value === 'wires' && !d.tiles.has(key(p)))
    ) {
      drag = { box: p, add: e.shiftKey }
      if (!e.shiftKey) selection.clear()
    } else if (e.shiftKey && !v.owner) {
      toggleSelection(p)
    } else {
      // Shift-click still toggles a part in the selection. A Shift drag
      // moves it while keeping its connections.
      const before = e.shiftKey ? new Set(selection) : null
      const fresh = !selection.has(key(p))
      if (fresh) {
        selection = $('filter').value === 'wires' ? new Set([key(p)]) : selectionAt(p)
        lastOffset = null
      }
      // A drag moves the selection freely and may change its connections.
      // Holding Shift at any point keeps them: wires leading to the selection
      // stretch, and letting go of Shift goes back to a free move.
      const group = [...selection]
      if (!e.altKey && isAttached(board, d, group)) {
        drag = { p, stretch: stretcher(s, d, lib, group, board) }
        setCut(!e.shiftKey)
      } else beginMove(p, e)
      if (drag) {
        drag.fresh = fresh
        if (before) drag.toggle = { before, p }
      }
    }
  }
  draw()
}
function hoverAction(p, e) {
  const v = board.cells.get(key(p))
  const a = mouse(e)
  const h = handles().some((p) => Math.hypot((p.x - cx) * size - a.x, (p.y - cy) * size - a.y) < 10)
  canvas.style.cursor =
    tool === 'wire'
      ? 'crosshair'
      : tool === 'select'
        ? h
          ? 'nwse-resize'
          : v
            ? v.kind === 'port' && v.source && !v.inside
              ? 'pointer'
              : 'move'
            : 'default'
        : ''
}
canvas.onpointermove = (e) => {
  record({ e: 'move', at: at2(exact(e)), buttons: e.buttons, shift: e.shiftKey })
  const p = tile(e)
  if (drag?.pan) {
    const a = mouse(e)
    cx = drag.cx - (a.x - drag.pan.x) / size
    cy = drag.cy - (a.y - drag.pan.y) / size
    draw()
    return
  }
  if (!drag) hoverAction(p, e)
  if (drag?.stretch || (drag?.part && !drag.copying)) {
    if (!equal(p, drag.p)) drag.moved = true
    setCut(!e.shiftKey)
  }
  const was = cursor
  cursor = exact(e)
  if (tool === 'wire' && (!drag || drag.stroke || drag.wipe) && brushKey(was) !== brushKey(cursor)) {
    hover = p
    if (drag?.wipe) wipePreview(drag, cursor)
    else if (drag) strokePreview(drag, cursor)
    return draw()
  }
  if (hover && equal(hover, p) && !e.shiftKey) return
  hover = p
  if (drag?.zone) return draw()
  if (drag?.wipe) wipePreview(drag, cursor)
  else if (drag?.repeat) repeatPreview(drag, p, e.shiftKey)
  else if (drag?.stretch && !drag.cut) stretchPreview(drag, p)
  else if (stamp || drag?.part) placement(p)
  else if (drag?.box) marquee = bounds([drag.box, p])
  else if (drag?.stroke) strokePreview(drag, cursor)
  draw()
}
// Show the keys that change the drag in progress.
function controls() {
  const el = $('controls')
  const item = (keys, label, on = false) =>
    `<span class="${on ? 'on' : ''}">${keys.map((k) => '<kbd>' + k + '</kbd>').join('')} ${label}</span>`
  let html = ''
  if (drag?.part && !drag.stretch && !drag.copying)
    html =
      item(['Shift'], drag.free ? 'Hold to keep connections' : 'Keeping connections', !drag.free) +
      item(['Esc'], 'Cancel')
  else if (drag?.stretch)
    html =
      item(['Shift'], drag.cut ? 'Hold to stretch wires' : 'Stretching wires', !drag.cut) +
      item(['Esc'], 'Cancel')
  else if (drag?.stroke) html = item(['1–9'], 'Width') + item(['Shift', '1–9'], 'Spacing') + item(['R'], 'Turn end') + item(['Esc'], 'Cancel')
  el.hidden = !html
  if (el.innerHTML !== html) el.innerHTML = html
}
// Switch a wired-part drag between extending its wires and cutting it free.
// A cut drag is an ordinary move of the part off its wires.
function toggleSelection(p) {
  const keys = $('filter').value === 'wires' ? [key(p)] : selectionAt(p)
  const remove = selection.has(key(p))
  for (const k of keys)
    if (remove) selection.delete(k)
    else selection.add(k)
}
function setCut(on) {
  const a = drag
  // A part with nothing to stretch moves freely; Shift adds the rule that
  // its connections must stay the same.
  if (a?.part && !a.stretch && !a.copying) {
    if (!!a.free === on) return
    a.free = on
    placement(hover || a.p)
    return draw()
  }
  if (!a?.stretch || !!a.cut === on) return
  a.cut = on
  a.free = on
  if (on) {
    if (!a.lift) {
      const { part, rest } = layerPatch(selection, true)
      a.lift = { part: center(part, a.p), rest }
    }
    a.part = a.lift.part
    a.rest = a.lift.rest
  } else {
    delete a.part
    delete a.rest
  }
  const p = hover || a.p
  if (on) placement(p)
  else stretchPreview(a, p)
  if (!on && equal(p, a.p)) preview = null
  draw()
}
// Lock to the dominant axis, switching only when the other clearly leads.
function stretchPreview(a, p) {
  const dx = p.x - a.p.x,
    dy = p.y - a.p.y
  if (dx || dy) a.moved = true
  const lead = a.axis === 'y' ? Math.abs(dx) - Math.abs(dy) : Math.abs(dy) - Math.abs(dx)
  if (!a.axis || lead > 1) a.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
  const n = a.axis === 'x' ? dx : dy
  const r = a.stretch(a.axis === 'x' ? (n > 0 ? 0 : 2) : n > 0 ? 1 : 3, Math.abs(n))
  // Show the board at this distance. A spot that would connect or cut
  // something is drawn in red and cannot be dropped on, but the drag goes on.
  a.view = r.reached ? r.board : null
  a.result = r.reached && !r.changed ? r : null
  if (!n) preview = null
  else if (r.reached && r.changed) {
    const names = new Set(r.changes)
    // Gates inside a chip keep the chip's own names, so match them by terminal only.
    const cells = touching(r.board, names)
    const labels = [...new Set(cells.map(terminalLabel))].slice(0, 4)
    preview = {
      cells,
      error:
        'Here this would change what ' +
        labels.join(', ') +
        ' connects to · keep dragging or go back' +
        (r.error ? ' · Stopped: ' + r.error : ''),
    }
  } else preview = { cells: [], message: r.error ? 'Stopped: ' + r.error : 'Release to move' }
}
// A short name for a terminal, such as Y or AND.B or NOT.
function terminalLabel(v) {
  if (v.kind === 'port' && !v.inside) return v.name
  const n = d.nodes.find((x) => x.id === v.owner)
  const name = n ? lib[n.type]?.name || nameOf(n.type) || n.type : ''
  return v.inside ? name + '.' + v.pin.split('.').pop() : name
}
canvas.onpointerup = (e) => {
  record({ e: 'up', at: at2(exact(e)), button: e.button, shift: e.shiftKey })
  const a = drag
  if (!a) return
  const p = (hover = tile(e))
  if (a.repeat) {
    repeatPreview(a, p, e.shiftKey)
    drag = null
    if (a.cols * a.rows === 1) {
      preview = null
      return draw()
    }
    return finishPlacement(false, true)
  }
  if (a.toggle && !a.moved && equal(p, a.p)) {
    drag = null
    preview = null
    selection = a.toggle.before
    toggleSelection(p)
    return draw()
  }
  if (a.part && !equal(p, a.p)) placement(p)
  drag = null
  if (a.stretch && !a.cut) {
    preview = null
    if (a.view && !a.result) notice('Not moved: that spot would change a connection.')
    if (a.result) {
      laid = { d: a.result.d, board: a.result.board }
      commit(a.result.d)
      if (!a.fresh) selection = new Set(a.result.keys)
    } else if (!a.moved) {
      const cell = board.cells.get(key(p))
      if (clickable(cell)) {
        inspectClick(p)
        if (a.fresh) selection.clear()
      }
    }
    return draw()
  }
  if (a.zone) {
    if (a.selecting && equal(a.zone, p)) return draw()
    if (a.resize !== undefined && !containsLamp(bounds([a.zone, p]), areaLamp)) {
      areaLamp = null
      notice('Keep the lamp inside its area.')
      return draw()
    }
    return assignArea(bounds([a.zone, p]))
  }
  if (a.menu) {
    preview = null
    return menu(e)
  }
  if (a.wipe) {
    wipePreview(a, cursor || exact(e))
    preview = null
    if (a.next) commit(a.next)
  } else if (a.box && marquee) {
    const keys = new Set([...board.cells.within(marquee)].map(key))
    selection = new Set([...(a.add ? selection : []), ...layerPatch(keys).chosen])
    lastOffset = null
  } else if (a.part) {
    const cell = board.cells.get(key(p))
    if (equal(a.p, p) && clickable(cell) && !a.copying) {
      inspectClick(p)
      if (a.fresh) selection.clear()
    }
    if (!equal(a.p, p)) {
      if (a.copying) lastOffset = point(p.x - a.p.x, p.y - a.p.y)
      if (a.fresh && preview?.error) selection.clear()
      // Keep a selection only if it existed before this drag.
      return finishPlacement(false, !a.fresh || a.copying)
    }
  } else if (a.stroke) {
    const v = board.cells.get(key(p))
    // A click on a crossing switches it between a bridge and a junction.
    if (equal(a.p, p) && v?.kind === 'wire' && !v.inside && (v.mask & 15) === 15) inspectClick(p)
    else {
      // A drag draws a stroke; a click in empty space puts down the brush.
      const f = exact(e)
      strokePreview(a, f)
      if (preview?.error) notice(preview.error)
      else if (preview?.next) commit(preview.next)
    }
  }
  marquee = preview = null
  draw()
}
canvas.onpointerleave = () => {
  if (!drag) {
    hover = preview = null
    draw()
  }
}
// A palette drag cancels the canvas pointer, so only abandon a canvas gesture.
canvas.onpointercancel = () => {
  if (!drag) return
  drag = marquee = preview = null
  draw()
}
const bindings = {
  select: ['Select', 'v'],
  wire: ['Wire', 'w'],
  pan: ['Pan', 'h'],
  pick: ['Pick', 'i'],
  rotate: ['Rotate', 'r'],
  mirror: ['Mirror horizontally', 'x'],
  flipY: ['Mirror vertically', 'y'],
  fit: ['Fit', 'f'],
  array: ['Repeat', 'a'],
  zone: ['Lamp area', 'z'],
  timeline: ['Timeline', 't'],
  tick: ['Step', '.'],
  picker: ['Component picker', 'tab'],
  playClock: ['Play / pause', 'space'],
}
const shortcut = (id) => db.keys[id] || bindings[id][1]
function settings() {
  modal(
    'Workbench settings',
    `<div class="row">Theme<select id="theme"><option value="dark">Charcoal</option><option value="light">Light</option></select></div><label><input id="miniToggle" type="checkbox" ${db.noMini ? '' : 'checked'}> Minimap on large boards</label>
 <p>Choose a shortcut and press a new key. Game inputs take priority during play. Space-drag pans. Shift-click extends a selection. Ctrl+Enter runs tests.</p>
 ${Object.entries(bindings)
   .map(
     ([k, [name]]) =>
       `<div class="row">${name}<span class="spacer"></span><button data-bind="${k}"><kbd>${shortcut(k).toUpperCase()}</kbd></button></div>`,
   )
   .join('')}<button id="defaults">Reset shortcuts</button>`,
  )
  $('theme').value = db.light ? 'light' : 'dark'
  $('theme').onchange = (e) => {
    db.light = e.target.value === 'light'
    theme()
    save()
    palette()
    draw()
  }
  $('miniToggle').onchange = (e) => {
    db.noMini = !e.target.checked
    save()
    draw()
  }
  on('defaults', () => {
    db.keys = {}
    save()
    settings()
  })
  for (const b of dialog.querySelectorAll('[data-bind]'))
    b.onclick = () => {
      b.textContent = 'Press a key'
      b.onkeydown = (e) => {
        if (e.key === 'Escape') return
        e.preventDefault()
        const k = e.code === 'Space' ? 'space' : e.key.toLowerCase()
        if (!/^[a-z.,;/]|^(space|tab)$/.test(k) || (k.length > 1 && !['space', 'tab'].includes(k)))
          return
        const other = Object.keys(bindings).find((id) => shortcut(id) === k)
        if (other) db.keys[other] = shortcut(b.dataset.bind)
        db.keys[b.dataset.bind] = k
        save()
        settings()
      }
    }
}
on('settings', settings)
// Save the current level as a file to share: the draft, the input switches and
// every saved chip it uses, including chips nested inside them.
// Every saved chip a design uses, including chips nested inside them.
function chipsOf(design) {
  const chips = {}
  const visit = (design) => {
    for (const n of design.nodes)
      if (lib[n.type] && !chips[n.type]) {
        chips[n.type] = lib[n.type]
        visit(lib[n.type].design)
      }
  }
  visit(design)
  return chips
}
function saveFile(name, file) {
  const text = JSON.stringify(
    file,
    (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : typeof v === 'bigint' ? v.toString() : v),
    1,
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const fileName = () => (s.name || 'level').toLowerCase().replace(/[^a-z0-9]+/g, '-')
on('download', () => {
  const chips = chipsOf(d)
  const file = {
    format: 'relay-level',
    version: 3,
    saved: new Date().toISOString(),
    level: { id: s.id, name: s.name, title: s.title },
    inputs: typeof bits === 'bigint' ? bits.toString() : bits,
    time,
    design: d,
    chips,
  }
  saveFile(fileName() + '.relay.json', file)
})
// A recording logs what the player does and what the game shows back, from
// the design it started on, so a problem can be replayed exactly: see
// replay.mjs. Pointer positions are in tiles, as the status bar shows them.
let recording = null
function record(event) {
  if (!recording) return
  const t = Math.round(performance.now() - recording.t0),
    text = JSON.stringify(event)
  // Repeats, such as a redraw that changed nothing recorded, are dropped.
  if (recording.last[event.e] === text) return
  recording.last[event.e] = text
  recording.file.events.push({ t, ...event })
}
const at2 = (q) => [Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100]
on('record', () => {
  if (!recording) {
    recording = {
      t0: performance.now(),
      last: {},
      file: {
        format: 'relay-recording',
        version: 1,
        started: new Date().toISOString(),
        level: { id: s.id, name: s.name, title: s.title },
        design: d,
        chips: chipsOf(d),
        events: [],
      },
    }
    notice('Recording. Show the problem, then press record again to save the file.')
    return draw()
  }
  const file = recording.file
  recording = null
  file.note = prompt('What went wrong? (optional)') || ''
  file.ended = new Date().toISOString()
  saveFile(fileName() + '.relay-recording.json', file)
  notice('Saved the recording. Attach the file to your report.')
  draw()
})
window.onkeyup = (e) => {
  if ((drag?.stretch || drag?.part) && e.key === 'Shift') return setCut(true)
  if (spaceHeld && e.code === 'Space') {
    spaceHeld = false
    if (!panMoved && !dialog.open && $('map').hidden) $('playClock').click()
  }
}
window.onblur = () => {
  spaceHeld = false
  panMoved = false
}
window.onkeydown = (e) => {
  if (dialog.open) return
  record({ e: 'key', key: e.key, code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey })
  if ((drag?.stretch || drag?.part) && e.key === 'Shift') return setCut(false)
  if (!$('map').hidden) {
    if (e.key === 'Escape') $('return').click()
    return
  }
  if (typing && e.key === 'Escape') {
    typing = false
    return showPrinted()
  }
  if (e.key === 'Escape') {
    if (e.target.matches('input,select')) e.target.blur()
    notice()
    choose('select')
    return
  }
  if (e.target.matches('input,select,textarea')) return
  const k = e.code === 'Space' ? 'space' : e.key.toLowerCase(),
    ctrl = e.ctrlKey || e.metaKey
  if (!ctrl && e.altKey && e.key === 'ArrowLeft') {
    e.preventDefault()
    return back()
  }
  if (ctrl && k === 'enter') {
    e.preventDefault()
    $('test').click()
    return
  }
  if (type(e)) return
  if (drag?.repeat && /^\d$/.test(k)) {
    repeatCount = (repeatCount + k).slice(-4)
    repeatPreview(drag, hover || drag.p, e.shiftKey)
    draw()
    return
  }
  if (drag?.repeat && k === 'enter') {
    repeatPreview(drag, hover || drag.p, false)
    drag = null
    return finishPlacement(false, true)
  }
  if (drag && !drag.stroke) return
  if (ctrl) {
    if (['z', 'c', 'v', 'd', 'a', 'y'].includes(k)) e.preventDefault()
    if (k === 'z' || k === 'y') $(e.shiftKey || k === 'y' ? 'redo' : 'undo').click()
    if (k === 'c') copy()
    if (k === 'd') duplicate()
    if (k === 'v') paste()
    if (k === 'a') {
      choose('select')
      selection = layerPatch(new Set([...board.cells.within(board.shape)].map(key))).chosen
      draw()
    }
    return
  }
  if (k === 'delete' || k === 'backspace') {
    if (areaLamp) return $('clearArea').click()
    // With nothing selected, delete whatever is under the pointer.
    if (!selection.size && hover && board.cells.has(key(hover))) selection = selectionAt(hover)
    return removeSelection()
  }
  if (k.startsWith('arrow') && selection.size) {
    e.preventDefault()
    offsetSelection(
      (k === 'arrowright') - (k === 'arrowleft'),
      (k === 'arrowdown') - (k === 'arrowup'),
      false,
    )
    return
  }
  // In the Wire tool the digits set how many wires a stroke draws, with
  // Shift how far apart, and R and Shift+R turn the brush.
  if (tool === 'wire' && (/^Digit[1-9]$/.test(e.code) || k === 'r') && !ctrl && !e.altKey) {
    e.preventDefault()
    if (k === 'r' && (drag?.stroke || drag?.wipe)) strokeEnd = turnEnd(strokeEnd, e.shiftKey ? -1 : 1)
    else if (k === 'r') strokeAngle = turnBrush(strokeAngle, spacing, e.shiftKey ? -1 : 1)
    else if (e.shiftKey) $('spacing').value = spacing = +e.code.slice(5)
    else $('lanes').value = width = +e.code.slice(5)
    if (drag?.stroke && cursor) strokePreview(drag, cursor)
    if (drag?.wipe && cursor) wipePreview(drag, cursor)
    return draw()
  }
  if (drag) return
  if (/^[1-9]$/.test(k) && db.favorites[+k - 1]) return add(db.favorites[+k - 1])
  const action = Object.keys(bindings).find((id) => shortcut(id) === k)
  if (!action) return
  e.preventDefault()
  if (k === 'space' && action === 'playClock') {
    if (!e.repeat) {
      spaceHeld = true
      panMoved = false
    }
    return
  }
  if (action === 'picker') return picker()
  if (action === 'fit' && e.shiftKey && selection.size) return fitRegion(selectionBounds(), 100)
  if (action === 'array' && selection.size) {
    const p = selectionBounds()
    startRepeat(point(p.right, p.bottom))
    notice('Move to repeat · Type a count · Enter or click to place')
    return
  }
  $(action).click()
}
$('mini').onclick = (e) => {
  const f = board.extent,
    r = e.target.getBoundingClientRect()
  const z = Math.min(r.width / f.w, r.height / f.h)
  cx = (f.left + f.right) / 2 + (e.clientX - r.left - r.width / 2) / z
  cy = (f.top + f.bottom) / 2 + (e.clientY - r.top - r.height / 2) / z
  draw()
}
let minimap = null
function overview() {
  const el = $('mini'),
    f = board.extent
  el.hidden =
    db.noMini || (f.w * size < canvas.clientWidth * 1.4 && f.h * size < canvas.clientHeight * 1.4)
  if (el.hidden) return
  const z = Math.min(el.clientWidth / f.w, el.clientHeight / f.h),
    x = (f.left + f.right) / 2,
    y = (f.top + f.bottom) / 2
  // Paint the board once per layout and theme, then only move the frame.
  const ratio = devicePixelRatio || 1
  const key = [el.clientWidth, el.clientHeight, ratio, document.documentElement.className].join()
  if (minimap?.board !== board || minimap.key !== key) {
    const picture = document.createElement('canvas')
    picture.style.width = el.clientWidth + 'px'
    picture.style.height = el.clientHeight + 'px'
    Object.defineProperties(picture, {
      clientWidth: { value: el.clientWidth },
      clientHeight: { value: el.clientHeight },
    })
    drawOverview(picture, board, x, y, z)
    minimap = { board, key, picture }
  }
  const g = el.getContext('2d')
  if (el.width !== minimap.picture.width || el.height !== minimap.picture.height) {
    el.width = minimap.picture.width
    el.height = minimap.picture.height
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, el.width, el.height)
  g.drawImage(minimap.picture, 0, 0)
  g.setTransform(ratio * z, 0, 0, ratio * z, ratio * (el.clientWidth / 2 - x * z), ratio * (el.clientHeight / 2 - y * z))
  g.strokeStyle = '#3cccfb'
  g.lineWidth = 2 / z
  g.strokeRect(
    cx - canvas.clientWidth / size / 2,
    cy - canvas.clientHeight / size / 2,
    canvas.clientWidth / size,
    canvas.clientHeight / size,
  )
}
load(db.at)
new ResizeObserver(draw).observe(canvas)
document.fonts.ready.then(draw)
