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
  dirs,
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
  expand,
  paint,
  erase,
  patch,
  place,
  side,
  step,
  buried,
  clash,
} from './grid.mjs'
import { route } from './routing.mjs'
import { stretcher, isAttached, differences } from './stretch.mjs'
import { render, value, overview as drawOverview } from './render.mjs'
import { createGpu } from './gpu.mjs'
import { arrangeLamps, physicalPanel, lampLabel, panelFor } from './panels.mjs'
import { traceFeedback } from './diagnostics.mjs'
import { timeline } from './timeline.mjs'
import { mountConsole } from './machine.mjs'
import { compile, verify, analyze, bitAt } from './engine.mjs'
import { levels, byName, ready, missing, courseOrder } from './levels.mjs'
import { wordOf, rangeLabel } from './buses.mjs'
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
// Raise this whenever a change means earlier saves can no longer be read.
// Saves under any other key are ignored.
const SAVE = 'workbench-v5'
const db = (await readSave(SAVE)) || {
  level: 0,
  drafts: {},
  lib: {},
  wins: {},
  serial: 0,
  favorites: [],
  recent: [],
  keys: {},
  best: {},
}
// Saved designs keep their tiles as plain data until they are used.
for (const i in db.drafts) db.drafts[i] = revive(db.drafts[i])
for (const c of Object.values(db.lib)) if (c.design) c.design = revive(c.design)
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
$('level').innerHTML = courseOrder.map((l) => `<option value="${l.index}">${l.title}</option>`).join('')
$('level').onchange = (e) => load(+e.target.value)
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

db.extra ??= {}
const available = () =>
  Object.fromEntries(Object.entries({ ...db.extra, ...db.wins }).filter(([, id]) => lib[id]))
let consoleUI,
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
  size = pitch,
  cx = 0,
  cy = 0
let hover,
  hoverZone = -1,
  drag,
  preview,
  stamp,
  clipboard,
  marquee,
  selection = new Set()
function save() {
  db.drafts[db.level] = d
  const failed = () => {
    $('saved').textContent = 'Unable to save locally'
  }
  if (!storage) return failed()
  const tx = storage.transaction('game', 'readwrite')
  tx.onabort = failed
  tx.oncomplete = () => {
    $('saved').innerHTML = '<i></i>Saved locally'
  }
  tx.objectStore('game').put(db, SAVE)
}
function load(i) {
  stopClock()
  consoleUI = null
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
  $('level').value = i
  document.activeElement?.blur()
  $('time').textContent = 'T = 0'
  $('filter').value = 'all'
  $('undo').disabled = $('redo').disabled = true
  $('search').value = ''
  $('parts').replaceChildren()
  $('verdict').textContent = ''
  db.level = i
  s = levels[i]
  d = db.drafts[i] || initial(s, !i)
  // A draft built under older rules, such as a part inside a chip's empty
  // corner, starts over rather than being repaired.
  let reset = false
  try {
    layout(s, d, lib)
  } catch {
    d = initial(s, !i)
    delete db.drafts[i]
    reset = true
  }
  bits = i ? 0 : 1
  undo = []
  redo = []
  hover = null
  dialog.close()
  resetTool('select')
  document.body.classList.toggle('software', !!s.program)
  $('console').hidden = !s.program
  $('library').disabled = !!s.program
  sidebar()
  if (s.program) {
    vm = board = null
    consoleUI = mountConsole(
      $('console'),
      s,
      db,
      () => {
        stopClock()
        save()
        queueTrace()
      },
      bindLevels,
      byName,
    )
    for (const k of ['playClock', 'tick', 'reset']) $(k).disabled = !consoleUI.step
    save()
    return
  }
  for (const k of ['playClock', 'tick', 'reset']) $(k).disabled = false
  update()
  fit()
  if (reset)
    notice('This design no longer fits the rules, since chips are now solid rectangles. It was reset.')
}
function sidebar() {
  $('mission').innerHTML = missionHeader()
  $('badge').textContent = s.name + (db.wins[s.name] ? ' ✓' : '')
  bindLevels($('mission'))
  truth()

  if (s.program) return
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
  const examples = s.examples ? byName[s.examples] : s
  const [cols, rows] = examples.panel
  $('truth').innerHTML = `<div class="label">Target · ${w} × ${h} lamps</div><div class="targets">${[
    0, 1, 2, 3,
  ]
    .map((x) => {
      const cells = Array.from({ length: cols * rows }, (_, i) => bitAt(examples.fn(x), i))
      return `<div><div class="lights" style="--cols:${cols};--rows:${rows}">${cells.map((on) => `<i class="${on ? 'on' : ''}"></i>`).join('')}</div><small>${x.toString(2).padStart(2, '0')}</small></div>`
    })
    .join('')}</div>`
}

function truth() {
  if (s.program) {
    $('truth').innerHTML = '<span class="label">Software · fixed hardware</span>'
    return
  }
  if (s.panel && (!s.step || s.examples)) return targetGuide()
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
  if (s.program) {
    if (consoleUI?.step?.()) stopClock()
    return
  }
  if (!$('drawer').hidden) closeTrace()
  if (vm) {
    const n = e.shiftKey ? 1000 : 1
    for (let i = 0; i < n; i++) vm.run(bits, true)
    time += n
    draw()
  }
})
on('reset', () => {
  stopClock()
  closeTrace()
  if (s.program) return consoleUI?.reset?.()
  vm?.reset()
  time = 0
  draw()
})

function report() {
  stopClock()
  return s.program ? consoleUI.report() : analyze(s, d, lib)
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
      if (s.program) return consoleUI?.inspect?.(rows[i].bits, rows[i].emission)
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
  const result = report()
  $('verdict').textContent = ''
  if (result.error) return showTrace(result)
  if (s.program) db.wins[s.name] = true
  else {
    const c = verify(s, d, lib, result)
    const id = 'c' + ++db.serial
    const previous = db.wins[s.name]
    if (previous)
      for (const list of [db.favorites, db.recent]) {
        const i = list.indexOf(previous)
        if (i >= 0) list[i] = id
      }
    lib[id] = { ...c, depth: vm.depth, shape: footprint(s, d, lib), design: copyDesign(d) }
    db.wins[s.name] = id
  }
  sidebar()
  notice()
  showTrace(result)
  $('verdict').textContent = '✓ ' + s.name + ' complete'
  if (!s.program) warnBuried()
  const next = ready(db.wins, s.name)[0]
  if (next) {
    $('verdict').innerHTML +=
      ' <button data-level="' + next.index + '">Next · ' + next.name + ' →</button>'
    bindLevels($('verdict'))
  }
  if (!s.program) {
    const prev = db.best[s.name] || {}
    db.best[s.name] = {
      area: Math.min(prev.area ?? Infinity, board.cells.size),
      depth: Math.min(prev.depth ?? Infinity, vm.depth),
      gates: Math.min(prev.gates ?? Infinity, tally(board).gates),
    }
  }
  save()
})
function missionHeader() {
  const needs = missing(s, db.wins)
  const reached = db.wins[s.name]
  return ` <h1>${s.title}</h1><p>${s.desc}</p>${needs.length && !reached ? `<p class="requires">Suggested first · ${needs.map((k) => `<button data-level="${byName[k].index}">${k}</button>`).join(' ')}</p>` : ''}<div id="truth"></div>${s.panel ? '<div id="lampTools"></div>' : ''}
 <div class="missionTools"></div>
 <details><summary>${icon('lightbulb')}Show hint<span class="spacer"></span>${icon('chevron-down')}</summary><p>${s.hint}</p></details>`
}
function bindLevels(root) {
  for (const el of root.querySelectorAll('[data-level]')) el.onclick = () => load(+el.dataset.level)
}
function course() {
  stopClock()
  hideMenu()
  atlas(db, s, load)
}
on('course', course)
on('brand', course)
on('library', () => {
  modal(
    'Save custom chip',
    `<p>Reuse your current wiring without completing this level. The chip takes ${s.ins.join(', ')} and returns ${s.outs.join(', ')}.</p>
  <input id="chipname" placeholder="Chip name" maxlength="10"><div id="error"></div><button class="primary" id="create">Save chip</button>`,
  )
  on('create', () => {
    try {
      const name = $('chipname').value.toUpperCase()
      if (!/^[A-Z][A-Z0-9_]{0,9}$/.test(name))
        throw Error('Start with a letter. Use letters, digits or underscores.')
      if (
        [
          'LOW',
          'HIGH',
          'NOT',
          'DIODE',
          'DELAY',
          'LAMP',
          'TAP',
          ...levels.map((l) => l.name),
          ...Object.keys(db.extra),
        ].includes(name)
      )
        throw Error('This name is already in use.')
      const machine = compile(s, d, lib)
      const table =
        !machine.state && s.ins.length <= 10 && s.outs.length <= 32
          ? Array.from({ length: 2 ** s.ins.length }, (_, i) => machine.run(i))
          : null
      const key = 'c' + ++db.serial
      db.extra[name] = key
      lib[key] = {
        source: s.index,
        depth: machine.depth,
        shape: footprint(s, d, lib),
        name,
        ins: s.ins,
        panel: s.panel,
        groupWidth: s.groupWidth,
        outs: s.outs,
        design: copyDesign(d),
        table,
      }
      save()
      sidebar()
      dialog.close()
      warnBuried()
    } catch (e) {
      $('error').textContent = e.message
    }
  })
})
on(
  'help',
  () =>
    modal(
      'Workbench controls',
      `
<p>Drag from a terminal edge or wire to connect. Drag across a track to bridge it, or end there to join. Click a switch to toggle it. Drag parts by their centers. Use Wire to start anywhere or click successive corners. Tab changes the bend and Backspace removes a corner.</p>
<p>Box-select on empty space. Shift adds or removes items. Drag the blue + handle to repeat. Hold Shift to vary gaps or type a count. Alt-drag duplicates. Select a lamp and pull its corners to resize its area.</p>
<p>Drag from the side of a bus to branch it through a Tap. Right-click to probe a signal. Double-click to inspect a chip. Space-drag pans and scrolling zooms.</p>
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
function commit(next, visualOnly = false) {
  undo.push(d)
  if (undo.length > 80) undo.shift()
  redo = []
  d = next
  selection.clear()
  drag = preview = marquee = null
  update(visualOnly)
}
function historyMove(a, b) {
  if (!a.length) return
  resetTool('select')
  b.push(d)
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
function tile(e) {
  const p = mouse(e)
  return point(Math.round(cx + p.x / size), Math.round(cy + p.y / size))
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
}
for (const t of ['pan', 'select', 'pick']) on(t, () => choose(t))
// The number on a bus tile, read from each bit's drivers, or from a port's
// own bits.
function busWord(v, second = false) {
  if (!vm) return 0
  const prefix = v.prefix || '',
    read = (k) => {
      try {
        return vm.read(prefix + k)
      } catch {
        return 0
      }
    }
  const word = second ? v.word2 : v.word
  if (word) return wordOf((list) => list.some(read), word)
  return wordOf(read, v.local || v.bits || [])
}
function formatWord(x, n) {
  const binary = x.toString(2).padStart(n, '0')
  return n <= 8 ? x + ' · ' + binary : x + ' · 0x' + x.toString(16).toUpperCase()
}
const widthOf = (v, second) => (second ? v.width2 : v.width) || 1
function detail(v) {
  if (!v) return ''
  if (v.kind === 'tap') {
    const lead = (v.inside ? lib[d.nodes.find((n) => n.id === v.owner).type].name + ' / ' : '') + 'Tap [' + rangeLabel(v.lo, v.hi) + ']'
    return (
      lead +
      ' · bus ' +
      (widthOf(v) > 1 ? formatWord(busWord(v), widthOf(v)) : Number(value(v, vm))) +
      ' · branch ' +
      (widthOf(v, true) > 1 ? formatWord(busWord(v, true), widthOf(v, true)) : Number(value(v, vm, true))) +
      (v.inside ? '' : ' · [ and ] shift the bits · Click to type them')
    )
  }
  if (widthOf(v) > 1 && !(v.mask & bridge)) {
    const n = widthOf(v),
      label = v.inside ? lib[d.nodes.find((n) => n.id === v.owner).type].name + ' / ' : ''
    const what = v.kind === 'port' ? v.name : 'Bus'
    return (
      label +
      what +
      ' · ' +
      n +
      ' bits = ' +
      formatWord(busWord(v), n) +
      (v.kind === 'port' && v.source && !v.inside && tool === 'select' ? ' · Click to set' : '')
    )
  }
  const label = v.inside ? lib[d.nodes.find((n) => n.id === v.owner).type].name + ' / ' : ''
  if (v.kind === 'fill') return label.slice(0, -3)
  if ((v.mask | v.internal) & bridge)
    return (
      label +
      'Bridge · horizontal ' +
      (widthOf(v) > 1 ? formatWord(busWord(v), widthOf(v)) : Number(value(v, vm))) +
      ' · vertical ' +
      (widthOf(v, true) > 1 ? formatWord(busWord(v, true), widthOf(v, true)) : Number(value(v, vm, true)))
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
    !db.level &&
    !drag &&
    tool === 'select' &&
    d.tiles.get('0,-2') === 5 &&
    equal(d.ports.B, point(0, 2)) &&
    !d.tiles.get('0,2') &&
    !board.cells.has('0,0')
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
  render(canvas, {
    board: (stretching && drag.view) || lifted || board,
    gpu,
    stamp: bits + ':' + time,
    vm,
    cx,
    cy,
    size,
    hover,
    hoverZone: drag || stamp || tool !== 'select' ? -1 : hoverZone,
    preview,
    selection: dragging ? null : selection,
    marquee,
    guide,
    loop,
    display,
    failures,
    handles: dragging ? [] : handles(),
    box: selection.size && !dragging ? selectionBounds() : null,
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
  controls()
  $('actions').hidden = !(selection.size || stamp) || !!drag
  $('filter').hidden = tool !== 'select'
  inspector()
  overview()
  canvas.dataset.tool = tool
  for (const t of ['pan', 'select', 'pick'])
    $(t).classList.toggle('active', tool === t)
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
    (hover && detail(board.cells.get(key(hover)))) ||
    (selection.size
      ? selection.size + ' tiles selected · Drag to move'
      : {
          pan: 'Drag to pan',
          select: 'Drag an edge to wire · Drag a center to move · Right-drag to erase',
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
  if (item === stamp && item.type === 'TAP' && spliceTap(item, p)) return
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
// A tap dropped on a straight wire takes that tile's place, turned so the
// wire runs through its bus sides.
function spliceTap(item, p) {
  const v = board.cells.get(key(p)),
    m = v?.mask & 15
  if (v?.kind !== 'wire' || v.inside || v.mask & bridge || (m !== 5 && m !== 10)) return false
  const r = (m === 5) === (item.r % 2 === 1) ? item.r : (item.r + 1) % 4
  const base = { ...d, tiles: d.tiles.copy() }
  base.tiles.delete(key(p))
  preview = { cells: [], ghost: true, message: 'Click to put a tap in this wire' }
  try {
    const next = place(base, item.part, { ...p, r, flip: false })
    const candidate = relayout(board, s, next, lib)
    preview.cells = [candidate.cells.get(key(p))]
    preview.next = next
  } catch (e) {
    preview.cells = [{ ...p, kind: 'tap', type: 'TAP', dir: r, lo: 0, hi: 0 }]
    preview.error = e.message
  }
  return true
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
// The pointer's projection onto the locked axis sets the end. Bends are added
// only on request, so a stroke stays predictable when the board is zoomed out.
function wirePreview(a, p, shift) {
  retrace(a)
  const from = a.turns.at(-1)
  const c = a.cursor || p
  if (!a.axis && Math.hypot(c.x - from.x, c.y - from.y) * size >= 16)
    a.axis = Math.abs(c.x - from.x) >= Math.abs(c.y - from.y) ? 'x' : 'y'
  const axis = a.axis || (Math.abs(p.x - from.x) >= Math.abs(p.y - from.y) ? 'x' : 'y')
  p = axis === 'x' ? point(p.x, from.y) : point(from.x, p.y)
  const turns = [...a.turns]
  if (!equal(turns.at(-1), p)) turns.push(p)
  a.path = turns
  const paths = turns.length > 1 ? [expand(turns)] : []
  preview = { cells: paths.flat() }
  const tap = branchTap(a, paths[0])
  try {
    let next
    try {
      next = paint(d, board, paths)
      // A branch from the side of a bus leaves through a tap.
      if (tap) {
        next.tiles.delete(key(tap))
        next.nodes = [...next.nodes, tap]
        preview.message =
          'Tap [' + rangeLabel(tap.lo, tap.hi) + '] · Type a bit or a range such as 0:7 · [ and ] shift it'
      }
    } catch (error) {
      if (shift || a.turns.length > 1 || !board.cells.has(key(p))) throw error
      // The search can be long, so a stroke keeps each answer it found.
      const k = key(turns[0]) + '>' + key(p)
      a.routes ||= new Map()
      if (!a.routes.has(k)) a.routes.set(k, route(board, turns[0], p))
      const path = a.routes.get(k)
      if (!path) throw error
      preview.cells = path
      next = paint(d, board, [path])
    }
    const candidate = relayout(board, s, next, lib)
    preview.next = next
    preview.ghost = true
    preview.cells = preview.cells.map((p) => candidate.cells.get(key(p))).filter(Boolean)
  } catch (e) {
    preview.error = e.message
  }
}
// A stroke that leaves a straight bus sideways starts with a tap. It takes
// the bit after the last one tapped from that bus, unless typed otherwise.
function branchTap(a, path) {
  if (!path || path.length < 2) return null
  const start = path[0],
    v = board.cells.get(key(start))
  if (v?.kind !== 'wire' || v.inside || v.mask & bridge || (v.width || 1) < 2) return null
  const m = v.mask & 15,
    i = dirs.findIndex((q) => q.x === path[1].x - start.x && q.y === path[1].y - start.y)
  if ((m !== 5 && m !== 10) || i % 2 === (m === 5 ? 0 : 1)) return null
  a.tap ??= { lo: nextBit(v), span: 1, typed: '' }
  return { id: freeIds(1)[0], type: 'TAP', x: start.x, y: start.y, r: i, lo: a.tap.lo, hi: a.tap.lo + a.tap.span - 1 }
}
// The bit after the last one tapped from the bus a tile belongs to.
function nextBit(v) {
  let last = -1
  for (const n of d.nodes)
    if (n.type === 'TAP') {
      const c = board.cells.at(n.x, n.y)
      if (c?.word && c.word === v.word) last = Math.max(last, c.hi)
    }
  return last + 1 < v.width ? last + 1 : 0
}
function freeIds(count) {
  const ids = new Set(d.nodes.map((n) => n.id)),
    found = []
  for (let serial = 1; found.length < count; serial++) if (!ids.has('g' + serial)) found.push('g' + serial)
  return found
}
const straightBus = (v) =>
  v?.kind === 'wire' && !v.inside && !(v.mask & bridge) && (v.width || 1) > 1 && [5, 10].includes(v.mask & 15)
// The straight run of a bus through a tile, end to end.
function busRun(v) {
  const along = (v.mask & 15) === 5 ? [0, 2] : [1, 3],
    run = [v]
  for (const i of along)
    for (let p = step(v, i), c = board.cells.get(key(p)); straightBus(c) && c.word === v.word; p = step(p, i), c = board.cells.get(key(p)))
      run.push(c)
  return run
}
// Fan a bus out: every tile of it with a pin right beside it becomes a tap
// facing that pin, taking the pin's width in bits, in order along the bus.
function tapBeside(tiles) {
  const run = tiles.filter(straightBus).sort((a, b) => a.x - b.x || a.y - b.y)
  if (!run.length) return notice('Choose a straight bus with pins beside it.')
  let bit = nextBit(run[0]),
    name
  const taps = []
  for (const v of run) {
    const across = (v.mask & 15) === 5 ? [1, 3] : [0, 2]
    const facing = across.filter((i) => {
      const n = board.cells.get(key(step(v, i)))
      return n && n.kind !== 'wire' && n.kind !== 'tap' && side(n, (i + 2) % 4)
    })
    if (facing.length !== 1) continue
    const n = board.cells.get(key(step(v, facing[0]))),
      w = n.width || 1
    // Only pins like the first one: the A pins of a column of adders, not
    // the B pins beside them.
    const label = n.terminal ?? n.name ?? n.type
    if (w >= v.width || (name !== undefined && label !== name)) continue
    name = label
    taps.push({ x: v.x, y: v.y, r: facing[0], lo: bit, hi: bit + w - 1 })
    bit += w
  }
  if (!taps.length) return notice('No pins beside this bus to tap.')
  const ids = freeIds(taps.length),
    next = { ...d, tiles: d.tiles.copy(), nodes: [...d.nodes] }
  taps.forEach((t, j) => {
    next.tiles.delete(key(t))
    next.nodes.push({ id: ids[j], type: 'TAP', ...t })
  })
  try {
    relayout(board, s, next, lib)
  } catch (e) {
    return notice(e.message)
  }
  commit(next)
  notice('Tapped ' + taps.length + ' pins, bits ' + taps[0].lo + ' to ' + taps.at(-1).hi + '.')
}
// Typing while a tap is on the stroke chooses its bits.
function tapKey(a, ch) {
  const t = a.tap
  if (ch === '[' || ch === ']') {
    t.lo = Math.max(0, t.lo + (ch === ']' ? t.span : -t.span))
    t.typed = ''
    return
  }
  const now = Date.now()
  if (now - (t.at || 0) > 1500) t.typed = ''
  t.at = now
  t.typed += ch
  const m = /^(\d+)(?::(\d*))?$/.exec(t.typed)
  if (!m) {
    t.typed = ''
    return
  }
  const lo = +m[1],
    hi = m[2] ? +m[2] : lo
  t.lo = Math.min(lo, hi)
  t.span = Math.abs(hi - lo) + 1
}
function selectionAt(p) {
  const v = board.cells.get(key(p))
  if (!v) return new Set()
  if (!v.owner) return new Set([key(p)])
  return new Set(ownedBy(board, v.owner).map(key))
}
function inspectClick(p) {
  const v = board.cells.get(key(p))
  if (v?.kind === 'port' && !v.inside && v.source) {
    if (!$('drawer').hidden) closeTrace()
    if (v.bits.length > 1) return busInput(v)
    const index = s.ins.indexOf(v.bits[0])
    setInput(index, !bitAt(bits, index))
    truth()
  } else if (v?.kind === 'tap' && !v.inside) tapRange(v)
  else if (v?.kind === 'wire' && !v.inside && (v.mask & 15) === 15) {
    const next = { ...d, tiles: d.tiles.copy() }
    next.tiles.set(key(p), next.tiles.get(key(p)) ^ bridge)
    commit(next)
  }
}
function setInput(index, on) {
  if (index < 0) return
  if (s.ins.length > 32) {
    const m = 1n << BigInt(index)
    bits = on ? BigInt(bits) | m : BigInt(bits) & ~m
  } else bits = (on ? bits | (1 << index) : bits & ~(1 << index)) >>> 0
}
// A popover near a tile, holding one text field.
function field(v, label, text, apply) {
  const r = canvas.getBoundingClientRect(),
    at = screenPoint(point(v.x, v.y + 0.6))
  pop(
    r.x + at.x - 80,
    r.y + at.y,
    '<form id="fieldForm" class="field"><label>' + label + ' <input id="fieldText" autocomplete="off"></label><button class="primary">Set</button></form>',
  )
  const input = $('fieldText')
  input.value = text
  input.select()
  input.focus()
  $('fieldForm').onsubmit = (e) => {
    e.preventDefault()
    try {
      apply(input.value.trim())
      hideMenu()
    } catch (err) {
      input.setCustomValidity(err.message)
      input.reportValidity()
      input.oninput = () => input.setCustomValidity('')
    }
  }
}
// A bus input takes its value as a number: decimal, 0x hex or 0b binary.
function busInput(v) {
  const n = v.bits.length
  field(v, v.name + ' · ' + n + ' bits', String(wordOf((k) => bitAt(bits, s.ins.indexOf(k)), v.bits)), (text) => {
    let x
    try {
      x = BigInt(text.replaceAll('_', ''))
    } catch {
      throw Error('Type a number such as 12, 0xC or 0b1100.')
    }
    if (x < 0n || x >= 1n << BigInt(n)) throw Error(v.name + ' holds 0 to ' + ((1n << BigInt(n)) - 1n) + '.')
    v.bits.forEach((k, j) => setInput(s.ins.indexOf(k), (x >> BigInt(j)) & 1n))
    truth()
    draw()
  })
}
// Change which bits a tap takes: one number or a range such as 8:15.
function tapRange(v) {
  field(v, 'Tap bits', rangeLabel(v.lo, v.hi), (text) => {
    const m = /^(\d+)(?:\s*[:-]\s*(\d+))?$/.exec(text)
    if (!m) throw Error('Type one bit such as 3, or a range such as 0:7.')
    let lo = +m[1],
      hi = m[2] === undefined ? lo : +m[2]
    if (hi < lo) [lo, hi] = [hi, lo]
    if (hi > 63) throw Error('A bus has at most 64 bits.')
    setTap(v.owner, lo, hi)
  })
}
function setTap(id, lo, hi) {
  const next = { ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, lo, hi } : n)) }
  relayout(board, s, next, lib)
  commit(next)
}
function sweep(p) {
  const a = drag.last
  const steps = Math.max(Math.abs(a.x - p.x), Math.abs(a.y - p.y))
  for (let i = 0; i <= steps; i++) {
    const f = steps ? i / steps : 0
    const k = key(point(Math.round(a.x + (p.x - a.x) * f), Math.round(a.y + (p.y - a.y) * f)))
    if (d.tiles.has(k)) {
      drag.keys.add(k)
      if (d.tiles.get(k) & bridge && steps)
        drag.axes.set(k, Math.abs(p.x - a.x) >= Math.abs(p.y - a.y) ? 5 : 10)
    }
  }
  drag.last = p
  preview = {
    cells: [...drag.keys].map(unpack),
    error: drag.keys.size ? 'Erase ' + drag.keys.size + ' wire tiles' : '',
  }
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

const basics = { NOT: 'NOT', DIODE: 'Diode', DELAY: 'Delay', 0: 'Low', 1: 'High', LAMP: 'Lamp', TAP: 'Tap' }
const baseTypes = ['NOT', 'DIODE', 'DELAY', '0', '1', 'LAMP', 'TAP']
const nameOf = (t) => lib[t]?.name || basics[t]
function matches(q) {
  return [...baseTypes, ...Object.values(available())].filter((t) =>
    (nameOf(t) + ' ' + (byName[nameOf(t)]?.title || '')).toLowerCase().includes(q.toLowerCase()),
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
  for (const t of a) (groups[lib[t] ? category(nameOf(t)) : 'Basics'] ??= []).push(t)
  $('parts').innerHTML =
    Object.entries(groups)
      .map(
        ([group, items]) =>
          `<details open><summary>${group}</summary><div class="tiles">${items
            .map((t) => {
              const i = db.favorites.indexOf(t)
              return `<div class="tile"><button data-type="${t}" draggable="true"><canvas></canvas>${nameOf(t)}</button><button class="fav ${i < 0 ? '' : 'chosen'}" title="Toggle favorite" data-fav="${t}">${i < 0 ? '☆' : i < 9 ? i + 1 : '★'}</button></div>`
            })
            .join('')}</div></details>`,
      )
      .join('') || '<p>No matching chips</p>'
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
        (byName[c?.name]?.desc ||
          {
            NOT: 'Inverts a signal.',
            DIODE: 'Passes a signal one way, from its back to its front. Signals joined at the front never flow back.',
            DELAY: 'Stores a signal for one tick.',
            0: 'Constant zero.',
            1: 'Constant one.',
            LAMP: 'Observe a signal without interrupting the wire.',
            TAP: 'Joins some bits of a bus to a narrower wire, both ways. Drop it on a bus, or drag a wire out of the side of a bus.',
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
  if (s.program) return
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
        (straightBus(v) ? '<button id="fan">Tap the pins beside this bus</button>' : '') +
        '<button id="focus">Inspect</button><button data-do="duplicate">Duplicate</button><button data-do="remove">Delete</button>'
      : '') +
      '<button id="pasteHere">Paste</button><button data-do="fit">Fit circuit</button>',
  )
  if (v) {
    on('watch', () => probe(k))
    on('focus', () => inspect(v))
  }
  if ($('vertical')) on('vertical', () => probe(k, true))
  if ($('fan'))
    on('fan', () => {
      const chosen = [...selection].map((q) => board.cells.get(q)).filter(straightBus)
      tapBeside(chosen.length > 1 ? chosen : busRun(v))
    })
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
      return `<section><div class="row"><h3>${c.name} · r${rev}</h3><span class="spacer"></span><button data-pin="${k}" class="${pinned.includes(k) ? 'active' : ''}" title="Pin inspector">${icon('pin')}</button><button data-hide="${k}">×</button></div><small>${k} · ${c.shape.w} × ${c.shape.h} · ${count} gates · depth ${c.depth ?? '–'}</small><select data-format>${['binary', 'hex', 'unsigned', 'signed'].map((m) => '<option ' + (mode === m ? 'selected' : '') + '>' + m + '</option>').join('')}</select>${group('Inputs', c.ins)}${group('Outputs', c.outs)}<div class="row"><button data-zoom="${k}">Inspect</button>${byName[c.name] || c.source !== undefined ? '<button data-level="' + (c.source ?? byName[c.name].index) + '" >Open design</button>' : ''}</div></section>`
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
// Each tile has five parts: the center and four edges, numbered like wire
// masks (0 right, 1 bottom, 2 left, 3 top). The center returns -1.
function zoneAt(p, e) {
  const a = mouse(e),
    dx = cx + a.x / size - p.x,
    dy = cy + a.y / size - p.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) <= 0.3) return -1
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3
}
// Edges that accept a wire: a wire anywhere, a part on its input and output sides.
function sockets(v) {
  if (!v) return 0
  if (v.kind === 'wire') return v.inside ? 0 : 15
  let m = 0
  for (let i = 0; i < 4; i++) if (side(v, i)) m |= 1 << i
  return m
}
// Pressing an edge with a socket starts a wire. A wire tile branches from
// anywhere until it is selected, after which its center moves it.
function isWireTarget(v, p, e) {
  if (!v) return false
  const z = zoneAt(p, e)
  if (v.kind === 'wire' && !v.inside) return z >= 0 || !selection.has(key(p))
  return z >= 0 && !!(sockets(v) & (1 << z))
}
// A wire drag keeps pinned anchors in turns and runs straight along one axis
// from the last anchor. The pressed edge sets the first axis. Turning pins
// the current end and continues along the other axis.
function wireStart(p, z = -1) {
  drag = { p, turns: [p], axis: z < 0 ? null : z % 2 ? 'y' : 'x' }
}
function turnWire(a) {
  if (a.path && !equal(a.path.at(-1), a.turns.at(-1))) a.turns = a.path.slice()
  a.axis = a.axis === 'y' ? 'x' : 'y'
}
function unpin(a) {
  if (a.turns.length > 1) a.turns.pop()
  a.axis = null
}
const axisOf = (a, b) => (a.y === b.y ? 'x' : 'y')
// Retracing a pinned segment removes everything after the point you return to.
// The tolerance is in screen pixels so it stays usable when zoomed out.
function retrace(a) {
  const c = a.cursor
  if (!c || a.turns.length < 2) return
  const tol = Math.max(0.5, 14 / size)
  for (let i = a.turns.length - 2; i >= 0; i--) {
    const u = a.turns[i],
      v = a.turns[i + 1]
    const q = point(
      Math.round(Math.min(Math.max(c.x, Math.min(u.x, v.x)), Math.max(u.x, v.x))),
      Math.round(Math.min(Math.max(c.y, Math.min(u.y, v.y)), Math.max(u.y, v.y))),
    )
    if (Math.hypot(c.x - q.x, c.y - q.y) > tol) continue
    if (i === a.turns.length - 2 && equal(q, v)) return
    a.turns = a.turns.slice(0, i + 1)
    if (!equal(q, u)) a.turns.push(q)
    a.axis = axisOf(u, v)
    return
  }
}
function beginMove(p, e) {
  const copying = e.altKey
  const { part, rest } = layerPatch(selection, !copying)
  if (!Number.isFinite(layout(s, part, lib).shape.x)) return
  drag = { p, part: center(part, p), rest: copying ? d : rest, copying, free: !e.shiftKey }
}
canvas.onpointerdown = (e) => {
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
    // Right-drag erases wire tiles. A right-click without moving opens the menu.
    if (stamp || tool === 'zone') choose('select')
    else drag = { erase: true, right: mouse(e), last: p, keys: new Set(), axes: new Map() }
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
    } else if (!e.altKey && $('filter').value === 'all' && isWireTarget(v, p, e))
      wireStart(p, zoneAt(p, e))
    else {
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
  const z = v ? zoneAt(p, e) : -1
  const wiring = !h && isWireTarget(v, p, e)
  canvas.style.cursor =
    tool === 'select'
      ? h
        ? 'nwse-resize'
        : wiring
          ? 'crosshair'
          : v
            ? z < 0 && v.kind === 'port' && v.source && !v.inside
              ? 'pointer'
              : 'move'
            : 'default'
      : ''
  const next = wiring && z >= 0 && v ? z : -1
  if (next !== hoverZone) {
    hoverZone = next
    if (hover && equal(hover, p)) draw()
  }
}
canvas.onpointermove = (e) => {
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
  if (drag?.turns) {
    const a = mouse(e)
    drag.cursor = point(cx + a.x / size, cy + a.y / size)
  }
  if (drag?.right && !drag.moved) {
    const a = mouse(e)
    if (Math.hypot(a.x - drag.right.x, a.y - drag.right.y) < 5) return
    drag.moved = true
    sweep(drag.last)
  }
  const fine = drag?.turns && (drag.turns.length > 1 || !drag.axis)
  if (hover && equal(hover, p) && !e.shiftKey && !fine) return
  hover = p
  if (drag?.zone) return draw()
  if (drag?.erase) sweep(p)
  else if (drag?.repeat) repeatPreview(drag, p, e.shiftKey)
  else if (drag?.stretch && !drag.cut) stretchPreview(drag, p)
  else if (stamp || drag?.part) placement(p)
  else if (drag?.box) marquee = bounds([drag.box, p])
  else if (drag?.turns) wirePreview(drag, p, e.shiftKey)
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
  else if (drag?.turns)
    html =
      item([shortcut('rotate').toUpperCase()], 'Turn') +
      item(['⌫'], 'Remove turn') +
      item(['Esc'], 'Cancel')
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
function finishWire(a, p, shift) {
  wirePreview(a, p, shift)
  if (a.path.length < 2) preview = null
  else if (preview.error) notice(preview.error)
  else commit(preview.next)
}
canvas.onpointerup = (e) => {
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
      if (cell?.kind === 'port' && cell.source && !cell.inside) {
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
  if (a.erase && !a.moved) {
    preview = null
    return menu(e)
  }
  if (a.erase && a.keys.size) {
    const next = { ...d, tiles: d.tiles.copy() }
    erase(next, a.keys, a.axes)
    commit(next)
  } else if (a.box && marquee) {
    const keys = new Set([...board.cells.within(marquee)].map(key))
    selection = new Set([...(a.add ? selection : []), ...layerPatch(keys).chosen])
    lastOffset = null
  } else if (a.part) {
    const cell = board.cells.get(key(p))
    if (equal(a.p, p) && cell?.kind === 'port' && cell.source && !cell.inside && !a.copying) {
      inspectClick(p)
      if (a.fresh) selection.clear()
    }
    if (!equal(a.p, p)) {
      if (a.copying) lastOffset = point(p.x - a.p.x, p.y - a.p.y)
      if (a.fresh && preview?.error) selection.clear()
      // Keep a selection only if it existed before this drag.
      return finishPlacement(false, !a.fresh || a.copying)
    }
  } else if (a.turns) {
    if (!equal(a.p, p)) finishWire(a, p, e.shiftKey)
    else {
      // A click on an edge selects without starting a wire.
      const v = board.cells.get(key(p))
      if (v?.kind === 'wire' && !v.inside && (v.mask & 15) === 15) inspectClick(p)
      else if (v) selection = selectionAt(p)
      else selection.clear()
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
    if (!s.program) palette()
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
on('download', () => {
  const chips = {}
  const visit = (design) => {
    for (const n of design.nodes)
      if (lib[n.type] && !chips[n.type]) {
        chips[n.type] = lib[n.type]
        visit(lib[n.type].design)
      }
  }
  visit(d)
  const file = {
    format: 'relay-level',
    version: 3,
    saved: new Date().toISOString(),
    level: { index: db.level, name: s.name, title: s.title },
    inputs: typeof bits === 'bigint' ? bits.toString() : bits,
    time,
    design: d,
    chips,
  }
  const text = JSON.stringify(
    file,
    (k, v) => (ArrayBuffer.isView(v) ? Array.from(v) : typeof v === 'bigint' ? v.toString() : v),
    1,
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = (s.name || 'level').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.relay.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})
function contact(e, pressed) {
  const i = s.keys?.indexOf(e.key.length === 1 ? e.key.toLowerCase() : e.key)
  if (
    i === undefined ||
    i < 0 ||
    (!playing && !pressed && !(bits & (1 << i))) ||
    (!playing && pressed && !e.key.startsWith('Arrow'))
  )
    return false
  if (selection.size && !playing) return false
  e.preventDefault()
  bits = pressed ? bits | (1 << i) : bits & ~(1 << i)
  draw()
  return true
}
window.onkeyup = (e) => {
  if ((drag?.stretch || drag?.part) && e.key === 'Shift') return setCut(true)
  if (spaceHeld && e.code === 'Space') {
    spaceHeld = false
    if (!panMoved && !dialog.open && $('map').hidden) $('playClock').click()
  }
  if (!s.program) contact(e, false)
}
window.onblur = () => {
  spaceHeld = false
  panMoved = false
}
window.onkeydown = (e) => {
  if (dialog.open) return
  if ((drag?.stretch || drag?.part) && e.key === 'Shift') return setCut(false)
  if (!$('map').hidden) {
    if (e.key === 'Escape') $('return').click()
    return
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
  if (s.program && ctrl && k === 't') {
    e.preventDefault()
    return $('timeline').click()
  }
  if (s.program && k !== 'space' && k !== '.') {
    if (!ctrl && !e.altKey) consoleUI?.keydown?.(e)
    return
  }
  if (!ctrl && contact(e, true)) return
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
  if (drag?.tap && !ctrl && (/^[\d:]$/.test(e.key) || e.key === '[' || e.key === ']')) {
    e.preventDefault()
    tapKey(drag, e.key)
    if (hover) wirePreview(drag, hover, false)
    return draw()
  }
  if (drag && !drag.turns) return
  if (!ctrl && (e.key === '[' || e.key === ']') && hover) {
    const v = board.cells.get(key(hover))
    if (v?.kind === 'tap' && !v.inside) {
      const span = v.hi - v.lo + 1,
        lo = Math.max(0, v.lo + (e.key === ']' ? span : -span))
      try {
        setTap(v.owner, lo, lo + span - 1)
      } catch (err) {
        notice(err.message)
      }
      return
    }
  }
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
  if (drag?.turns && (k === shortcut('rotate') || k === 'backspace')) {
    e.preventDefault()
    if (k === 'backspace') unpin(drag)
    else turnWire(drag)
    if (hover) wirePreview(drag, hover, false)
    return draw()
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
load(db.level)
new ResizeObserver(draw).observe(canvas)
document.fonts.ready.then(draw)
