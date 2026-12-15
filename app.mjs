import {
  containsLamp,
  setLampArea,
  repeatPart,
  stackSlices,
  point,
  key,
  unpack,
  equal,
  bridge,
  empty,
  initial,
  bounds,
  layout,
  blueprint,
  footprint,
  lanes,
  bankRoute,
  brushCells,
  paint,
  erase,
  patch,
  place,
} from './grid.mjs'
import { route, migrate, exposeSlice } from './routing.mjs'
import { render, value } from './render.mjs'
import { arrangeLamps, physicalPanel, lampLabel } from './panels.mjs'
import { traceFeedback } from './diagnostics.mjs'
import { timeline } from './timeline.mjs'
import { mountConsole } from './machine.mjs'
import { compile, verify, analyze, bitAt } from './engine.mjs'
import { levels, byName, ready, missing, courseOrder } from './levels.mjs'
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
const current = await readSave('tiles-v1')
const prior = current ? null : await readSave('progress')
const imported = prior?.grid ? migrate(prior, levels) : null
const db = current || imported?.db || { level: 0, drafts: {}, lib: {}, wins: {}, serial: 0 }
const lib = db.lib,
  dialog = document.querySelector('dialog'),
  canvas = $('canvas')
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
const spacing = () => Math.min(128, Math.max(1, Math.floor(+$('spacing').value) || 1))
$('spacing').onchange = () => {
  $('spacing').value = spacing()
  draw()
}
const pitch = 52
let s,
  d,
  vm,
  board,
  bits,
  time,
  undo = [],
  redo = [],
  tool = 'paint',
  width = 1,
  verticalBrush = false,
  size = pitch,
  cx = 0,
  cy = 0
let hover,
  drag,
  preview,
  stamp,
  clipboard,
  marquee,
  selection = new Set(),
  pending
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
  tx.objectStore('game').put(db, 'tiles-v1')
}
function load(i) {
  stopClock()
  consoleUI?.stop?.()
  consoleUI = null
  display = false
  loop = []
  db.level = i
  s = levels[i]
  d = db.drafts[i] || initial(s, !i)
  if (s.panel && !d.lampGrid && !d.nodes.length && !Object.keys(d.tiles).length && !d.panel) {
    const defaults = initial({ ...s, panel: null })
    if (JSON.stringify(d.ports) === JSON.stringify(defaults.ports)) d = initial(s)
  }
  bits = i ? 0 : 1
  undo = []
  redo = []
  width = 1
  hover = null
  dialog.close()
  resetTool('paint')
  document.body.classList.toggle('software', !!s.program)
  $('console').hidden = !s.program
  $('library').disabled = !!s.program
  sidebar()
  if (s.program) {
    vm = board = null
    consoleUI = mountConsole($('console'), s, db, save, bindLevels, byName)
    save()
    return
  }
  update()
  fit()
}
function sidebar() {
  $('mission').innerHTML = missionHeader()
  on('mapLink', course)
  bindLevels($('mission'))
  truth()
  on('timeline', () => showTrace(report()))
  if (s.program) return
  setupLamps()
  if ($('align'))
    on('align', () => {
      try {
        const next = exposeSlice(s, d, lib)
        if (next === d) return notice('Edge pins are already aligned for stacking.')
        resetTool('paint')
        commit(next)
        fit()
      } catch (e) {
        notice(e.message)
      }
    })
  if (s.slice)
    on('stack', () => {
      try {
        const type = db.wins[s.slice]
        if (!type) throw Error('Complete ' + s.slice + ' first.')
        const stack = stackSlices(s, type, lib)
        resetTool('paint')
        commit(stack)
        fit()
      } catch (e) {
        notice(e.message)
      }
    })
  if (s.step)
    on('playClock', () => {
      if (playing) return stopClock()
      playing = setInterval(() => {
        if (!dialog.open) $('tick').click()
      }, 260)
      $('playClock').textContent = 'Pause'
    })
  const types = ['NOT', 'DELAY', '0', '1', 'LAMP', ...Object.values(available())]
  $('parts').innerHTML =
    '<span class="label">Build</span>' +
    types
      .map((type, i) => {
        const c = lib[type],
          name = c?.name || { DELAY: 'Delay', LAMP: 'Lamp', 0: 'Low', 1: 'High' }[type] || type
        return (
          (i === 5 ? '<b></b>' : '') +
          `<button data-type="${type}" draggable="true" title="${name} · ${c ? c.shape.w + ' × ' + c.shape.h : '1 × 1'}"><canvas></canvas>${name}</button>`
        )
      })
      .join('')
  for (const el of document.querySelectorAll('[data-type]')) {
    const type = el.dataset.type
    el.onclick = () => add(type)
    el.ondragstart = (e) => {
      add(type)
      e.dataTransfer.setData('text/plain', type)
    }
    const view = lib[type] ? blueprint(lib[type], lib) : layout(s, single(type), lib),
      f = view.shape
    render(el.querySelector('canvas'), {
      board: view,
      mini: true,
      size: Math.min(35, 55 / f.w, 35 / f.h),
      cx: (f.left + f.right) / 2,
      cy: (f.top + f.bottom) / 2,
    })
  }
}
function setupLamps() {
  if (!s.panel) return
  const old = !d.lampGrid
  const nested = d.lampGrid === 'nested'
  let message = old
    ? 'Legacy layout kept. Arrange lamps to move the output terminals onto a spaced grid.'
    : nested
      ? 'Reading the lamps inside your chips.'
      : 'Pitch 1 packs lamps together. Arrange moves lamps and leaves wires in place. Draw custom rectangles with Lamp area.'
  if (!old)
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
      const view = layout(s, next, lib)
      if (view.lampError) throw Error(view.lampError)
      resetTool('paint')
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
  if ($('playClock')) $('playClock').textContent = 'Play'
}
function notice(msg = '') {
  $('toast').hidden = !msg
  $('toast').textContent = msg
}
on('toast', () => notice())
on('tick', (e) => {
  if (vm) {
    const n = e.shiftKey ? 1000 : 1
    for (let i = 0; i < n; i++) vm.run(bits, true)
    time += n
    draw()
  }
})
on('reset', () => {
  vm?.reset()
  time = 0
  draw()
})

function report() {
  stopClock()
  consoleUI?.stop?.()
  return s.program ? consoleUI.report() : analyze(s, d, lib)
}
function showTrace(result) {
  timeline(
    s,
    result,
    modal,
    s.program
      ? null
      : (rows, i) => {
          dialog.close()
          vm?.reset()
          if (s.step) for (let j = 0; j < i; j++) vm?.run(rows[j].bits, true)
          time = s.step ? i : 0
          bits = rows[i].bits
          truth()
          draw()
        },
  )
}
on('test', () => {
  const result = report()
  if (result.error) return showTrace(result)
  if (s.program) db.wins[s.name] = true
  else {
    const c = verify(s, d, lib, result)
    const id = 'c' + ++db.serial
    lib[id] = { ...c, shape: footprint(s, d, lib), design: structuredClone(d) }
    db.wins[s.name] = id
  }
  sidebar()
  notice()
  complete(result)
  save()
})
function missionHeader() {
  const needs = missing(s, db.wins)
  const reached = db.wins[s.name]
  return `<div class="row"><span class="badge">${s.name} ${reached ? '✓' : ''}</span><span class="spacer"></span><button id="mapLink">${icon('workflow')}Level map</button></div>
 <h1>${s.title}</h1><p>${s.desc}</p>${needs.length && !reached ? `<p class="requires">Suggested first · ${needs.map((k) => `<button data-level="${byName[k].index}">${k}</button>`).join(' ')}</p>` : ''}<div id="truth"></div>${s.panel ? '<div id="lampTools"></div>' : ''}
 <div class="missionTools"><button id="timeline">Test timeline</button>${['FULL', 'SLICE4'].includes(s.name) ? '<button id="align" title="Route terminals to opposite edges for stacking">Align pins</button>' : ''}${s.slice ? '<button id="stack" title="Rebuild with touching slices · Undo to restore">Stack ' + s.slice + '</button>' : ''}${s.step ? '<button id="playClock">Play</button>' : ''}</div>
 <details><summary>${icon('lightbulb')}Show hint<span class="spacer"></span>${icon('chevron-down')}</summary><p>${s.hint}</p></details>`
}
function bindLevels(root) {
  for (const el of root.querySelectorAll('[data-level]')) el.onclick = () => load(+el.dataset.level)
}
function complete(result) {
  const next = ready(db.wins, s.name)
  modal(
    'Level complete',
    `<p>Passed ${result.rows.length.toLocaleString()} ${s.program ? 'output samples across 16 inputs.' : s.step ? 'clock cycles.' : s.vectors ? 'directed and sampled inputs.' : 'input combinations.'} ${s.program ? 'Program saved.' : 'Your ' + s.name + ' chip is ready to use. ' + score()}</p>
 <button id="passedTrace">Review timeline</button>
 <h2>${next.length ? 'Choose your next build' : 'All challenges complete'}</h2>
 <div class="cards choices">${next.map((l) => `<button data-level="${l.index}"><span class="badge">${l.name}</span>${l.title}<span class="spacer"></span>${icon('arrow-right')}</button>`).join('')}</div>
 <button id="mapLinkDialog">${icon('workflow')}View full level map</button>`,
  )
  bindLevels(dialog)
  on('passedTrace', () => showTrace(result))
  on('mapLinkDialog', course)
}
function score() {
  const value = board.cells.size
  db.scores ??= {}
  const prior = db.scores[s.name]
  db.scores[s.name] = Math.min(prior ?? Infinity, value)
  return value + ' tiles · depth ' + vm.depth + (prior ? ' · previous best ' + prior + ' tiles' : '')
}
function course() {
  const wins = db.wins
  const done = courseOrder.filter((l) => wins[l.name]).length
  const status = (l) => (wins[l.name] ? 'Complete' : missing(l, wins).length ? 'Later' : 'Ready')
  const xpos = (l) => 96 + 188 * l.x,
    ypos = (l) => 32 + 74 * l.y
  function edge(parent, child) {
    const a = byName[parent],
      b = child
    const x = xpos(a),
      y = ypos(a) + 23,
      u = xpos(b),
      v = ypos(b) - 23
    const via = { 'MUX-ALU': 189, 'REG-COUNT': 284, 'DEC-GLYPH': 566, 'BIT-TEXT': 375 }[
      parent + '-' + child.name
    ]
    const path =
      parent === 'CHAR' && b.name === 'TEXT'
        ? `M${x},${y} V${v - 19} H${u + 49} V${v}`
        : parent === 'DEC' && b.name === 'RAM'
          ? `M${x},${y} V${y + 19} H378 V${v - 10} H${u} V${v}`
          : via === undefined
            ? `M${x},${y} V${y + 12} H${u} V${v}`
            : `M${x},${y} V${y + 11} H${via} V${v - 12} H${u} V${v}`
    return `<path class="${wins[parent] ? 'passed' : ''}" data-from="${parent}" data-to="${b.name}" d="${path}" />`
  }
  const base = courseOrder.filter((l) => l.y < 8)
  const edges = base.flatMap((l) => l.needs.map((n) => edge(n, l))).join('')
  const nodes = base
    .map((l) => {
      return `<button data-level="${l.index}" class="levelNode ${status(l)} ${l === s ? 'current' : ''}" style="left:${xpos(l) - 80}px;top:${ypos(l) - 23}px" title="${l.needs.length ? 'Builds on ' + l.needs.join(', ') : 'Start here'}">
   <span>${l.title}</span><small>${l.name} · ${status(l)}${l === s ? ' · here' : ''}</small></button>`
    })
    .join('')
  const chapters = [
    ['Tileable logic', 'SLICE4 ADD32 DEMUX CMP SHIFT DIV SERIAL'],
    ['Dedicated machines', 'LIGHTS DICE WATCH LOCK BEAT PAD BALL RALLY PADDLE COURT'],
    ['Build your computer', 'TRIPLE MAC BANK HEX PANEL CURSOR ASM CONTROL EDITOR'],
    ['Program your computer', 'ECHO BLINK FORMULA DOWN FIB SQUARE CHASE'],
    ['Open engineering', 'MUL'],
  ]
  const projects = chapters
    .map(
      ([title, names]) =>
        '<h2>' +
        title +
        '</h2><div class="projectGrid">' +
        names
          .split(' ')
          .map((k) => {
            const l = byName[k]
            return `<button data-level="${l.index}" class="project ${status(l)} ${s === l ? 'current' : ''}"><strong>${l.title}</strong><small>${k} · ${status(l)}</small><small>← ${l.needs.join(' + ')}</small></button>`
          })
          .join('') +
        '</div>',
    )
    .join('')
  modal(
    'Level map · ' + done + ' / ' + levels.length + ' complete',
    `
 <div class="mapKey"><span class="Complete">Complete</span><span class="Ready">Ready</span><span class="Later">Later</span><span class="spacer"></span>Follow the paths or open any build.</div>
 <div class="mapScroll"><button id="toProjects">Machines and software ↓</button><div class="mapGrid"><svg viewBox="0 0 944 584" aria-hidden="true">${edges}</svg>${nodes}</div><div id="projects">${projects}</div></div>
 <div id="mapInfo"></div>`,
  )
  dialog.classList.add('mapDialog')
  on('toProjects', () => $('projects').scrollIntoView())
  const focus = (l) => {
    const needs = missing(l, wins)
    const children = levels.filter((n) => n.needs.includes(l.name))
    $('mapInfo').textContent =
      l.title +
      '  ·  ' +
      (needs.length
        ? 'Suggested first — ' + needs.join(', ')
        : l.needs.length
          ? 'Builds on ' + l.needs.join(', ')
          : 'Start here') +
      (children.length ? '  ·  Leads to ' + children.map((n) => n.name).join(', ') : '')
    for (const path of dialog.querySelectorAll('[data-from]'))
      path.classList.toggle('lit', [path.dataset.from, path.dataset.to].includes(l.name))
  }
  for (const el of dialog.querySelectorAll('.levelNode,.project'))
    el.onfocus = el.onmouseenter = () => focus(levels[+el.dataset.level])
  focus(s)
  bindLevels(dialog)
  dialog.querySelector('.mapGrid').onmouseleave = () => focus(s)
  dialog.querySelector('.current').scrollIntoView({ block: 'nearest', inline: 'center' })
}
on('course', course)
on('bench', fit)
on('library', () => {
  const ids = Object.values(available())
  modal(
    'My chips',
    '<button class="primary" id="custom">Save current circuit as a chip</button><br>' +
      (ids.length
        ? '<p>Select a chip to add it to this circuit.</p><div class="cards">' +
          ids
            .map(
              (k) =>
                `<button data-chip="${k}">${lib[k].name}<span class="spacer"></span>${lib[k].shape.w} × ${lib[k].shape.h} grid · ${lib[k].ins.length} in · ${lib[k].outs.length} out ${icon('plus')}</button>`,
            )
            .join('') +
          '</div>'
        : '<p>Pass a level to save your first chip. You can reuse it in any level. Existing circuits keep their original versions.</p>'),
  )
  on('custom', () => {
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
            'DELAY',
            'LAMP',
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
          shape: footprint(s, d, lib),
          name,
          ins: s.ins,
          panel: s.panel,
          groupWidth: s.groupWidth,
          outs: s.outs,
          design: structuredClone(d),
          table,
        }
        save()
        sidebar()
        dialog.close()
      } catch (e) {
        $('error').textContent = e.message
      }
    })
  })
  for (const b of dialog.querySelectorAll('[data-chip]'))
    b.onclick = () => {
      dialog.close()
      add(b.dataset.chip)
    }
})
on('help', () =>
  modal(
    'Workbench guide',
    `
<p><strong>Wire.</strong> Drag between tiles or click two endpoints. Turn as you drag, or hold Shift to constrain a straight line. A single click toggles a switch. Drag a straight wire through an aligned NOT or Delay, or place the gate on the wire. Moving or deleting the gate leaves the wire in place. Gates take input on the left and send their result right. Rotate with R.</p>
<p><strong>Crossings.</strong> Continue straight across a wire to make an insulated bridge. Stop on it to join signals with OR. Click a bridge or four-way junction to switch between them. Hover to read each signal.</p>
<p><strong>Parallel lanes.</strong> Choose a width and set Pitch to the distance between neighboring wires in tiles. Start at the first tile. R turns the hover preview. Dragging sets the stroke direction. Extra lanes extend down for a horizontal stroke or right for a vertical stroke. Leave room for the entire bus to turn.</p>
<p><strong>Arrays.</strong> Choose a part or select a patch. Array repeats it in both directions. Opposite pins on touching chip edges connect automatically. Align pins on FULL or SLICE4 before saving to use Stack in the next level.</p>
<p><strong>Test timeline.</strong> Review expected signals at any time. Jump between failures and inspect the selected sample on the grid.</p>
<p><strong>Displays.</strong> Wire the square lamps directly. Choose Lamp area (Z), click a lamp and drag a rectangle that includes its tile. Delete resets the selected lamp to one tile. The area follows the lamp when you move it. Zoom out or choose Display view to see solid pixels. Use chip lamps reads the grid inside your saved components. Place a Lamp from the dock over a wire to probe it. Display view fades the wiring.</p>
<p><strong>Build.</strong> Click a part, then click a compatible tile. Hold Shift for repeated placement. R rotates and F mirrors. I picks a tile. Esc cancels. Right-drag or E erases wire tiles.</p>
<p><strong>Move.</strong> Choose Select (V) to drag terminals or chips, or box-select a region. Box-select wires to move them with components. Ctrl C and Ctrl V copy and paste parts and wires. Delete removes them. Level terminals stay unique. Ctrl Z undoes edits.</p>
<p><strong>Inspect.</strong> Scroll to zoom. Pan with H or middle-drag. The clock samples all delays together. Space ticks once. Shift-click Tick runs 1,000 cycles. A saved chip keeps its original layout and internal signals. Connect its violet terminals from an open edge.</p>`,
  ),
)
on('array', () => {
  let part
  if (stamp) part = place(empty(), stamp.part, { ...stamp, x: 0, y: 0 })
  else if (selection.size) part = patch(d, board, selection, false).part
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
  tool = t
  areaLamp = null
  drag = stamp = marquee = preview = pending = null
  selection.clear()
}
function choose(t) {
  resetTool(t)
  draw()
}
function add(type) {
  if (!Object.hasOwn(lib, type) && !['NOT', 'DELAY', '0', '1', 'LAMP'].includes(type)) return
  resetTool('place')
  stamp = { part: single(type), type, r: 0, flip: false }
  if (hover) placement(hover)
  draw()
}
function update(visualOnly = false) {
  board = layout(s, d, lib)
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
  const cells = [...board.cells.values()]
  $('stats').innerHTML = [
    ['Occupied tiles', cells.length],
    ['Lamps', board.lamps.length],
    [
      'Wire tiles',
      cells.filter((v) => v.kind === 'wire' || (v.kind === 'gate' && (v.mask || v.internal))).length,
    ],
    ['Bridges', cells.filter((v) => (v.internal | v.mask) & bridge).length],
    ['NOT gates', cells.filter((v) => v.type === 'NOT').length],
    ['Stored bits', cells.filter((v) => v.type === 'DELAY').length],
    ['Compiled depth', vm?.depth ?? '—'],
  ]
    .map(([name, n]) => '<div><span>' + name + '</span><strong>' + n + '</strong></div>')
    .join('')
  save()
  truth()
  draw()
}
function commit(next, visualOnly = false) {
  undo.push(d)
  if (undo.length > 80) undo.shift()
  redo = []
  d = next
  selection.clear()
  drag = preview = marquee = pending = null
  update(visualOnly)
}
function historyMove(a, b) {
  if (!a.length) return
  resetTool('paint')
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
function fitRegion(f, maxSize = pitch) {
  cx = (f.left + f.right) / 2
  cy = (f.top + f.bottom) / 2
  size = Math.min(
    maxSize,
    (canvas.clientWidth - 16) / (f.w + 3),
    Math.max(60, canvas.clientHeight - 88) / (f.h + 2),
  )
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
  if (tool === 'zone') return choose('paint')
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
  if (tool === 'zone') resetTool('paint')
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
for (const t of ['paint', 'erase', 'pan', 'select', 'pick']) on(t, () => choose(t))
for (const el of document.querySelectorAll('[data-width]'))
  el.onclick = () => {
    width = +el.dataset.width
    choose('paint')
  }
function detail(v) {
  if (!v) return ''
  const label = v.inside ? lib[d.nodes.find((n) => n.id === v.owner).type].name + ' / ' : ''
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
  return (
    label +
    (v.lamp ? (v.name ? 'Lamp ' + v.name : 'Probe lamp') : v.name || v.type || 'Wire') +
    ' = ' +
    Number(value(v, vm))
  )
}
function draw() {
  if (!board) return
  vm?.run(bits)
  const guide =
    !db.level &&
    !drag &&
    !pending &&
    tool === 'paint' &&
    d.tiles['0,-2'] === 5 &&
    equal(d.ports.B, point(0, 2)) &&
    !d.tiles['0,2'] &&
    !board.cells.has('0,0')
  const brush =
    tool === 'paint' && hover && !preview && !drag?.pan
      ? brushCells(hover, width, verticalBrush, spacing())
      : null
  const areaPreview = drag?.zone && hover ? bounds([drag.zone, hover]) : null
  const invalidArea = areaPreview && !containsLamp(areaPreview, areaLamp)
  render(canvas, {
    board,
    vm,
    cx,
    cy,
    size,
    hover,
    brush,
    preview,
    selection,
    marquee,
    guide,
    loop,
    display,
    areaTool: tool === 'zone',
    areaLamp,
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
  canvas.dataset.tool = tool
  for (const t of ['paint', 'pan', 'erase', 'select', 'pick'])
    $(t).classList.toggle('active', tool === t)
  for (const el of document.querySelectorAll('[data-width]'))
    el.classList.toggle('active', +el.dataset.width === width && tool === 'paint')
  for (const el of document.querySelectorAll('[data-type]'))
    el.classList.toggle('active', stamp?.type === el.dataset.type)
  $('zoom').textContent = +((size / pitch) * 100).toPrecision(3) + '%'
  $('time').innerHTML = icon('clock-3') + ' T = ' + time
  $('undo').disabled = !undo.length
  $('redo').disabled = !redo.length
  $('remove').disabled = $('copy').disabled = !selection.size
  $('mirror').disabled = !selection.size && !stamp
  $('rotate').disabled = $('mirror').disabled && !(tool === 'paint' && width > 1)
  $('rotate').title = tool === 'paint' ? 'Turn brush preview (R)' : 'Rotate chip (R)'
  const f = board.shape
  $('count').textContent = f.w + ' × ' + f.h + ' · ' + board.cells.size + ' tiles'
  const msg =
    preview?.error ||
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
    (pending
      ? 'Click an endpoint · Esc to cancel'
      : selection.size
        ? selection.size + ' tiles selected · Drag to move'
        : {
            paint:
              width > 1
                ? 'Paint ' + width + ' parallel wires · R to turn preview'
                : 'Drag to wire · Click a switch to toggle',
            erase: 'Drag over wire tiles to erase',
            pan: 'Drag to pan',
            select: 'Drag parts to move · Draw a box to select',
            place: 'Click to place · R rotate · F mirror · Shift repeat',
            pick: 'Click a tile to pick it up',
          }[tool])
  $('guide').textContent = msg
  $('guide').style.color = invalidArea || preview?.error ? '#c54126' : ''
}
function placement(p) {
  const item = stamp || drag
  const t = { ...p, r: item.r, flip: item.flip }
  const base = item.rest || d
  const ghost = layout(s, place(empty(), item.part, t), lib)
  const cells = [...ghost.cells.values()]
  preview = { cells, ghost: true }
  try {
    const next = place(base, item.part, t)
    const candidate = layout(s, next, lib)
    preview.cells = cells.map((v) => candidate.cells.get(key(v)))
    preview.next = next
  } catch (e) {
    preview.error = e.message
  }
}
function center(part, p) {
  return place(empty(), part, { x: -p.x, y: -p.y })
}
function copy() {
  if (!selection.size) return
  const { part } = patch(d, board, selection, false)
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
function orient(flip) {
  if (tool === 'paint' && width > 1 && !flip) {
    verticalBrush = !verticalBrush
    draw()
    return
  }
  if (stamp) {
    if (flip) {
      stamp.flip = !stamp.flip
      stamp.r = (4 - stamp.r) % 4
    } else stamp.r = (stamp.r + 1) % 4
    if (hover) placement(hover)
    draw()
    return
  }
  if (!selection.size) return
  const { part, rest, chosen } = patch(d, board, selection)
  const pivot = bounds([...chosen].map(unpack))
  drag = { part: center(part, pivot), rest, r: flip ? 0 : 1, flip }
  placement(pivot)
  drag = null
  finishPlacement(false, true)
}
on('copy', copy)
on('rotate', () => orient(false))
on('mirror', () => orient(true))
on('remove', () => {
  if (!selection.size) return
  const { rest } = patch(d, board, selection, false)
  commit(rest)
})
function finishPlacement(repeat, select = false) {
  if (!preview) return
  const { error, cells, next } = preview
  preview = null
  if (error) {
    notice(error)
    draw()
    return
  }
  if (!repeat) resetTool(select ? 'select' : 'paint')
  commit(next)
  if (select) selection = new Set(cells.map(key))
  draw()
}
// The pointer defines axis-aligned runs. A turn offsets the entire bus.
function wirePreview(a, p, shift) {
  let from = a.turns.at(-1)
  let dx = p.x - from.x,
    dy = p.y - from.y
  if (!a.axis && (dx || dy)) a.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
  const horizontal = a.axis === 'x'
  if (shift) p = horizontal ? point(p.x, from.y) : point(from.x, p.y)
  let corner = horizontal ? point(p.x, from.y) : point(from.x, p.y)
  if (!shift && dx && dy && Math.abs(horizontal ? dy : dx) >= 2 && !a.click) {
    a.turns.push(corner)
    a.axis = horizontal ? 'y' : 'x'
  }
  const turns = [...a.turns]
  if (!equal(turns.at(-1), corner)) turns.push(corner)
  if (!equal(turns.at(-1), p)) turns.push(p)
  if (width > 1 && turns.length > 1) verticalBrush = turns[0].x === turns[1].x
  const paths =
    (turns.length <= 3 && bankRoute(board, turns[0], p, width, spacing())) ||
    lanes(turns, width, spacing())
  preview = { cells: paths.flat() }
  try {
    let next
    try {
      next = paint(d, board, paths)
    } catch (error) {
      if (width !== 1 || shift || turns.length > 3 || !board.cells.has(key(p))) throw error
      const path = route(board, turns[0], p)
      if (!path) throw error
      preview.cells = path
      next = paint(d, board, [path])
    }
    const candidate = layout(s, next, lib)
    preview.next = next
    preview.ghost = true
    preview.cells = preview.cells.map((p) => candidate.cells.get(key(p))).filter(Boolean)
  } catch (e) {
    preview.error = e.message
  }
}
function selectionAt(p) {
  const v = board.cells.get(key(p))
  if (!v) return new Set()
  if (!v.owner) return new Set([key(p)])
  return new Set([...board.cells].filter(([, u]) => u.owner === v.owner).map(([k]) => k))
}
function inspectClick(p) {
  const v = board.cells.get(key(p))
  if (v?.kind === 'port' && !v.inside && v.source) {
    const index = s.ins.indexOf(v.name)
    bits = s.ins.length > 32 ? BigInt(bits) ^ (1n << BigInt(index)) : bits ^ (1 << index)
    truth()
  } else if (v?.kind === 'wire' && !v.inside && (v.mask & 15) === 15) {
    const next = structuredClone(d)
    next.tiles[key(p)] ^= bridge
    commit(next)
  } else pending = p
}
function sweep(p) {
  const a = drag.last
  const steps = Math.max(Math.abs(a.x - p.x), Math.abs(a.y - p.y))
  for (let i = 0; i <= steps; i++) {
    const f = steps ? i / steps : 0
    const k = key(point(Math.round(a.x + (p.x - a.x) * f), Math.round(a.y + (p.y - a.y) * f)))
    if (Object.hasOwn(d.tiles, k)) {
      drag.keys.add(k)
      if (d.tiles[k] & bridge && steps)
        drag.axes.set(k, Math.abs(p.x - a.x) >= Math.abs(p.y - a.y) ? 5 : 10)
    }
  }
  drag.last = p
  preview = {
    cells: [...drag.keys].map(unpack),
    error: drag.keys.size ? 'Erase ' + drag.keys.size + ' wire tiles' : '',
  }
}
canvas.oncontextmenu = (e) => e.preventDefault()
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
    finishPlacement(e.shiftKey)
  }
}
canvas.onpointerdown = (e) => {
  if (drag) return
  e.preventDefault()
  canvas.setPointerCapture(e.pointerId)
  const p = (hover = tile(e)),
    v = board.cells.get(key(p))
  notice()
  if (e.button === 1 || tool === 'pan') {
    drag = { pan: mouse(e), cx, cy }
    return
  }
  if (tool === 'zone') {
    if (e.button === 2) {
      areaLamp = null
      draw()
      return
    }
    if (!areaLamp) {
      if (!v?.lamp) return notice('Click a lamp first, then drag a rectangle.')
      if (v.inside) return notice('Edit this lamp in its original chip.')
      areaLamp = v
      drag = { zone: p, selecting: true }
    } else drag = { zone: p }
    draw()
    return
  }
  if (e.button === 2 || tool === 'erase') {
    if (stamp || pending) {
      choose('paint')
      return
    }
    drag = { erase: true, last: p, keys: new Set(), axes: new Map() }
    sweep(p)
  } else if (stamp) {
    placement(p)
    finishPlacement(e.shiftKey)
    return
  } else if (tool === 'pick') {
    const node = d.nodes.find((n) => n.id === v?.owner)
    if (node) add(node.type)
    else choose('paint')
    return
  } else if (tool === 'select') {
    if (!selection.has(key(p))) selection = selectionAt(p)
    if (selection.size) {
      const { part, rest } = patch(d, board, selection)
      drag = { p, part: center(part, p), rest }
    } else drag = { box: p }
  } else {
    drag = { p: pending || p, turns: [pending || p], click: !!pending }
    pending = null
  }
  draw()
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
  if (hover && equal(hover, p) && !e.shiftKey) return
  hover = p
  if (drag?.zone) return draw()
  if (drag?.erase) sweep(p)
  else if (stamp || drag?.part) placement(p)
  else if (drag?.box) marquee = bounds([drag.box, p])
  else if (drag) wirePreview(drag, p, e.shiftKey)
  else if (pending) wirePreview({ turns: [pending], click: true }, p, e.shiftKey)
  draw()
}
canvas.onpointerup = (e) => {
  const a = drag
  if (!a) return
  const p = (hover = tile(e))
  if (a.part && !equal(p, a.p)) placement(p)
  drag = null
  if (a.zone) {
    if (a.selecting && equal(a.zone, p)) return draw()
    return assignArea(bounds([a.zone, p]))
  }
  if (a.erase && a.keys.size) {
    const next = structuredClone(d)
    erase(next, a.keys, a.axes)
    commit(next)
  } else if (a.box && marquee) {
    const { left, right, top, bottom } = marquee
    const keys = new Set(
      [...board.cells]
        .filter(([, v]) => v.x >= left && v.x <= right && v.y >= top && v.y <= bottom)
        .map(([k]) => k),
    )
    selection = patch(d, board, keys).chosen
  } else if (a.part) {
    if (!equal(p, a.p)) return finishPlacement(false, true)
  } else if (!a.box && !a.pan && !a.erase) {
    if (equal(a.p, p)) {
      if (!a.click) inspectClick(p)
    } else {
      wirePreview(a, p, e.shiftKey)
      if (preview.error) notice(preview.error)
      else commit(preview.next)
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
canvas.onpointercancel = () => choose('paint')
function contact(e, pressed) {
  const i = s.keys?.indexOf(e.key.length === 1 ? e.key.toLowerCase() : e.key)
  if (i === undefined || i < 0) return false
  e.preventDefault()
  bits = pressed ? bits | (1 << i) : bits & ~(1 << i)
  draw()
  return true
}
window.onkeyup = (e) => {
  if (!dialog.open && e.target.tagName !== 'INPUT') contact(e, false)
}
window.onkeydown = (e) => {
  if (dialog.open || e.target.tagName === 'INPUT') return
  if (s.program) {
    if (!e.ctrlKey && !e.metaKey && !e.altKey) consoleUI?.keydown?.(e)
    return
  }
  if (contact(e, true)) return
  if (e.key === 'Escape') {
    notice()
    choose('paint')
    return
  }
  if (drag) return
  const k = e.key.toLowerCase()
  if (e.ctrlKey || e.metaKey) {
    if (['z', 'c', 'v', 'd'].includes(k)) e.preventDefault()
    if (k === 'z') $(e.shiftKey ? 'redo' : 'undo').click()
    if (k === 'c' || k === 'd') copy()
    if (k === 'v' || k === 'd') paste()
    return
  }
  if (k === 'z' && board.lamps.length) return $('zone').click()
  if (k === 'delete' || k === 'backspace') $(areaLamp ? 'clearArea' : 'remove').click()
  if (e.code === 'Space') {
    e.preventDefault()
    $('tick').click()
  }
  const action = { h: 'pan', v: 'select', w: 'paint', e: 'erase', r: 'rotate', f: 'mirror', i: 'pick' }[
    k
  ]
  if (action) $(action).click()
  if (['1', '2', '4', '8'].includes(k)) document.querySelector('[data-width="' + k + '"]').click()
}
load(db.level)
if (imported?.skipped)
  notice(
    imported.skipped +
      ' older designs could not fit on tiles. The original save remains in this browser.',
  )
new ResizeObserver(fit).observe(canvas)
document.fonts.ready.then(draw)
