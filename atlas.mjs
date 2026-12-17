import { levels, courseOrder, byName, missing } from './levels.mjs'
import { vectors } from './engine.mjs'
import { layout, blueprint, copyDesign } from './grid.mjs'
import { render } from './render.mjs'
import {
  wins as winsOf,
  copiesOf,
  addSolution,
  removeSolution,
  shelveCopy,
  shelveSolution,
  passing,
  label,
  describe,
  starting,
  specOf,
} from './solutions.mjs'
const groups = {
  Logic: 'OR NOR AND XOR MUX DEC DEMUX',
  Arithmetic: 'HALF FULL ADD4 SLICE4 ADD32 ALU CMP SHIFT TRIPLE MAC MUL',
  Memory: 'BIT REG RAM BANK COUNT DIV SERIAL',
  Displays: 'BAR CHAR DIGIT GLYPH SCREEN TEXT PANEL',
  Machines: 'LIGHTS DICE WATCH LOCK BEAT PAD BALL RALLY PADDLE COURT',
  Computer: 'CPU HEX CURSOR ASM CONTROL EDITOR COMPUTER',
  Software: 'ECHO BLINK FORMULA DOWN FIB SQUARE CHASE',
}
export const category = (k) =>
  Object.keys(groups).find((g) => groups[g].split(' ').includes(k)) || 'My designs'
export function miniature(canvas, board) {
  const f = board.extent
  render(canvas, {
    board,
    mini: true,
    size: Math.min(canvas.clientWidth / (f.w + 0.35), canvas.clientHeight / (f.h + 0.35)),
    cx: (f.left + f.right) / 2,
    cy: (f.top + f.bottom) / 2,
  })
}
const $ = (id) => document.getElementById(id)
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => '&#' + c.charCodeAt(0) + ';')
// The levels screen. The left sidebar holds the parts the workbench offers;
// drag a solution or a passing copy there from the right to add it.
export function atlas(db, current, load, save, close) {
  const map = $('map'),
    wins = winsOf(db),
    latest = (name) => copiesOf(db, name)[0]
  const status = (l) =>
    l.sandbox ? 'Free build' : wins[l.name] ? 'Complete' : missing(l, wins).length ? 'Later' : 'Ready'
  const pos = {}
  let headings = ''
  const rows = [
    ['Logic', 'OR'],
    ['', 'TAP'],
    ['', 'NOR AND CHAR'],
    ['', 'XOR MUX DEMUX DEC BAR'],
    ['Arithmetic · memory · displays', 'HALF CMP SHIFT BIT DIGIT GLYPH'],
    ['', 'FULL REG SERIAL DIV TEXT'],
    ['', 'SLICE4 ADD4 RAM SCREEN PANEL'],
    ['', 'ADD32 ALU COUNT BANK HEX'],
    ['Dedicated machines · arcade', 'LIGHTS DICE WATCH LOCK BEAT'],
    ['', 'PAD BALL PADDLE'],
    ['', 'RALLY'],
    ['', 'COURT'],
    ['Computer · assembly tools', 'TRIPLE CPU CURSOR ASM'],
    ['', 'MAC EDITOR'],
    ['', 'CONTROL'],
    ['', 'COMPUTER'],
    ['Software', 'ECHO'],
    ['', 'BLINK FORMULA DOWN'],
    ['', 'CHASE SQUARE FIB'],
    ['Hardware sprint', 'MUL'],
    ['Sandbox', 'SANDBOX'],
  ]
  let height = 0
  for (const [heading, list] of rows) {
    if (heading) {
      headings += '<h3 style="left:155px;top:' + height + 'px">' + heading + '</h3>'
      height += 36
    }
    const a = list.split(' ')
    a.forEach((k, i) => (pos[k] = { x: 625 + 210 * (i - (a.length - 1) / 2), y: height }))
    height += 125
  }
  const edges = levels
    .flatMap((l) =>
      l.needs.map((k) => {
        const a = pos[k],
          b = pos[l.name]
        const mid = (a.y + 78 + b.y) / 2
        return `<path data-edge="${k} ${l.name}" d="M${a.x} ${a.y + 78} C${a.x} ${mid} ${b.x} ${mid} ${b.x} ${b.y}"/>`
      }),
    )
    .join('')
  map.hidden = false
  map.innerHTML = `<div class="maptop"><button id="return">← Workbench</button><h2>Level map</h2><small>${levels.filter((l) => wins[l.name]).length} / ${levels.filter((l) => !l.sandbox).length} complete</small><span class="spacer"></span><select id="jump" aria-label="Find level">${courseOrder.map((l) => `<option value="${l.name}">${l.title}</option>`).join('')}</select><button id="outMap">−</button><button id="fitMap">Fit</button><button id="inMap">+</button></div>
 <div id="atlas"><section id="shelf"></section><div id="panMap"><div id="graph"><svg width="1250" height="${height}">${edges}</svg>${headings}${levels.map((l) => `<button data-level="${l.index}" style="left:${pos[l.name].x - 87}px;top:${pos[l.name].y}px;--mark:var(--${wins[l.name] ? 'green' : missing(l, wins).length ? 'muted' : 'accent'})"><small>${l.name} · ${status(l)}</small><span>${l.title}</span>${latest(l.name) ? '<canvas></canvas>' : ''}</button>`).join('')}</div></div><section id="mapDetail"></section></div>`
  const pan = $('panMap'),
    graph = $('graph')
  let x = 0,
    y = 0,
    z = Math.min(1, pan.clientWidth / 1260)
  function move() {
    graph.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'
  }
  function zoom(r, u = pan.clientWidth / 2, v = pan.clientHeight / 2) {
    const old = z
    z = Math.max(0.12, Math.min(2, z * r))
    x = u - ((u - x) * z) / old
    y = v - ((v - y) * z) / old
    move()
  }
  function focus(l, center) {
    const { name } = l
    $('jump').value = name
    if (center) {
      z = Math.max(0.66, z)
      x = pan.clientWidth / 2 - pos[name].x * z
      y = Math.min(pan.clientHeight * 0.4, 65 * z) - pos[name].y * z
      move()
    }
    for (const el of graph.querySelectorAll('[data-edge]'))
      el.classList.toggle('lit', el.dataset.edge.split(' ').includes(name))
    for (const el of graph.querySelectorAll('button'))
      el.classList.toggle('current', +el.dataset.level === l.index)
    const example = l.sandbox
      ? 'None: the sandbox has no tests.'
      : l.program
      ? 'Input 3 → ' + l.fn(3).join(', ')
      : l.step
        ? (() => {
            let st = 0
            return vectors(l)
              .slice(0, 5)
              .map((i) => {
                const q = l.view ? l.view(st, i) : st
                st = l.step(st, i)
                return i + ' → ' + q
              })
              .join(' · ')
          })()
        : vectors(l)
            .slice(0, 4)
            .map((i) => i + ' → ' + l.fn(i))
            .join(' · ')
    const solutions = db.solutions[name] ?? [],
      copies = copiesOf(db, name)
    // The best of each stat across every passing copy.
    const best = copies.length
      ? Object.fromEntries(
          ['area', 'delay', 'gates', 'cycles'].map((k) => [k, Math.min(...copies.map((c) => c.stats[k] ?? Infinity))]),
        )
      : null
    $('mapDetail').innerHTML =
      `<span class="badge">${category(name)} · ${status(l)}</span><h1>${l.title}</h1><p>${l.desc}</p><h3>Sample inputs → outputs</h3><p>${example}</p>
  ${best ? `<h3>Personal bests</h3><p>${best.area} area · delay ${best.delay} · ${best.gates} gates${best.cycles < Infinity ? ' · ' + best.cycles + ' cycles' : ''}</p>` : ''}
  <div class="row"><h3>Solutions</h3><span class="spacer"></span><button id="newSolution">+ New</button></div>
  <p class="hint">Open one to edit it. Drag one to the parts sidebar on the left to use it as a chip.</p>
  <div class="entries">${solutions
    .map((x) => {
      const ok = passing(db, name, x)
      return `<div class="entry" draggable="true" data-solution="${x.id}"><canvas></canvas><div><input value="${esc(x.name)}" aria-label="Solution name" data-rename="${x.id}"><small>${l.sandbox ? 'no tests' : ok ? '✓ passing' : 'not passing as it is now'}${db.open[name] === x.id ? ' · open' : ''}</small><span><button data-open="${x.id}">Open</button><button data-copy="${x.id}">Copy</button><button data-delete="${x.id}">Delete</button></span></div></div>`
    })
    .join('')}</div>
  <h3>Passing copies</h3>
  <div class="entries">${
    copies
      .map(
        (c) =>
          `<div class="entry" draggable="true" data-copy-id="${c.id}"><canvas></canvas><div><strong>${esc(c.name)}</strong><small>${describe(c.stats)}${c.time ? ' · ' + new Date(c.time).toLocaleString() : ''}</small><span><button data-view="${c.id}">Open read-only</button></span></div></div>`,
      )
      .join('') || '<p class="hint">Each time a solution passes, a read-only copy of it is kept here.</p>'
  }</div>
  <h3>Suggested first</h3><p>${l.needs.map((k) => `<button data-parent="${k}">${k}${wins[k] ? ' ✓' : ''}</button>`).join('') || 'Start here'}</p>`
    for (const el of $('mapDetail').querySelectorAll('[data-solution]')) {
      const x = solutions.find((y) => y.id === el.dataset.solution)
      miniature(el.querySelector('canvas'), layout(specOf(l, x.design), x.design, db.lib))
      el.ondragstart = (e) => e.dataTransfer.setData('text/plain', JSON.stringify({ level: name, solution: x.id }))
    }
    for (const el of $('mapDetail').querySelectorAll('[data-copy-id]')) {
      miniature(el.querySelector('canvas'), blueprint(db.lib[el.dataset.copyId], db.lib))
      el.ondragstart = (e) => e.dataTransfer.setData('text/plain', JSON.stringify({ copy: el.dataset.copyId }))
    }
    const open = (o) => {
      map.hidden = true
      load(l.index, o)
    }
    for (const b of $('mapDetail').querySelectorAll('[data-open]')) b.onclick = () => open({ solution: b.dataset.open })
    for (const b of $('mapDetail').querySelectorAll('[data-view]')) b.onclick = () => open({ copy: b.dataset.view })
    $('newSolution').onclick = () => {
      addSolution(db, name, starting(l, !l.index))
      save()
      focus(l, false)
    }
    for (const b of $('mapDetail').querySelectorAll('[data-copy]'))
      b.onclick = () => {
        const x = solutions.find((y) => y.id === b.dataset.copy)
        addSolution(db, name, copyDesign(x.design), x.name + ' copy')
        save()
        focus(l, false)
      }
    for (const b of $('mapDetail').querySelectorAll('[data-delete]'))
      b.onclick = () => {
        const x = solutions.find((y) => y.id === b.dataset.delete)
        if (!confirm('Delete ' + x.name + '? Its passing copies stay.')) return
        removeSolution(db, name, x.id)
        save()
        focus(l, false)
      }
    for (const el of $('mapDetail').querySelectorAll('[data-rename]'))
      el.onchange = () => {
        solutions.find((y) => y.id === el.dataset.rename).name = el.value.trim() || 'Untitled'
        save()
        focus(l, false)
      }
    for (const b of map.querySelectorAll('[data-parent]'))
      b.onclick = () => focus(byName[b.dataset.parent], true)
  }
  // The parts the workbench offers. A solution that has not passed as it is
  // now goes in marked untested, with a warning.
  let warning = ''
  function shelf() {
    $('shelf').innerHTML = `<h2>Workbench parts</h2><p class="hint">NOT, Diode, Delay, Low, High and Lamp are always there. Drag solutions or passing copies here.</p>${warning ? '<p class="warn">' + warning + '</p>' : ''}<div class="entries">${db.sidebar
      .filter((k) => db.lib[k])
      .map(
        (k) =>
          `<div class="entry" data-part="${k}"><canvas></canvas><div><strong>${db.lib[k].untested ? '⚠ ' : ''}${esc(label(db, k))}</strong><small>${db.lib[k].untested ? 'untested' : 'passed'}</small><span><button data-remove="${k}">Remove</button></span></div></div>`,
      )
      .join('')}</div>`
    for (const el of $('shelf').querySelectorAll('[data-part]'))
      miniature(el.querySelector('canvas'), blueprint(db.lib[el.dataset.part], db.lib))
    for (const b of $('shelf').querySelectorAll('[data-remove]'))
      b.onclick = () => {
        db.sidebar = db.sidebar.filter((k) => k !== b.dataset.remove)
        warning = ''
        save()
        shelf()
      }
  }
  $('shelf').ondragover = (e) => {
    e.preventDefault()
    $('shelf').classList.add('over')
  }
  $('shelf').ondragleave = () => $('shelf').classList.remove('over')
  $('shelf').ondrop = (e) => {
    e.preventDefault()
    $('shelf').classList.remove('over')
    const o = JSON.parse(e.dataTransfer.getData('text/plain') || '{}')
    warning = ''
    try {
      if (o.copy) shelveCopy(db, o.copy)
      else if (o.solution) {
        const l = byName[o.level],
          x = db.solutions[o.level].find((y) => y.id === o.solution)
        if (!l.sandbox && !passing(db, o.level, x))
          warning = esc(l.name + ' · ' + x.name) + ' has not passed as it is now. It was added marked untested.'
        shelveSolution(db, l, x)
      } else return
    } catch (err) {
      warning = 'Could not add it: ' + esc(err.message)
    }
    save()
    shelf()
  }
  shelf()
  for (const b of graph.querySelectorAll('button')) {
    const l = levels[b.dataset.level],
      c = latest(l.name)
    if (c) miniature(b.querySelector('canvas'), blueprint(db.lib[c.id], db.lib))
    b.onclick = () => focus(l, false)
    b.ondblclick = () => {
      map.hidden = true
      if (l !== current) load(l.index)
    }
  }
  $('jump').onchange = (e) => focus(byName[e.target.value], true)
  $('return').onclick = () => {
    map.hidden = true
    close()
  }
  $('outMap').onclick = () => zoom(0.8)
  $('inMap').onclick = () => zoom(1.25)
  $('fitMap').onclick = () => {
    z = Math.min(pan.clientWidth / 1260, pan.clientHeight / height)
    x = (pan.clientWidth - 1250 * z) / 2
    y = 0
    move()
  }
  pan.onwheel = (e) => {
    e.preventDefault()
    const r = pan.getBoundingClientRect()
    zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
  }
  pan.onpointerdown = (e) => {
    if (e.target.closest('button')) return
    pan.setPointerCapture(e.pointerId)
    const a = e.clientX - x,
      b = e.clientY - y
    pan.onpointermove = (f) => {
      x = f.clientX - a
      y = f.clientY - b
      move()
    }
  }
  pan.onlostpointercapture = () => (pan.onpointermove = null)
  focus(current, true)
}
