import { levels, courseOrder, byName, missing } from './levels.mjs'
import { vectors } from './engine.mjs'
import { layout, initial, blueprint } from './grid.mjs'
import { render } from './render.mjs'
const groups = {
  Logic: 'OR NOR AND XOR MUX DEC DEMUX',
  Arithmetic: 'HALF FULL ADD4 SLICE4 ADD32 ALU CMP SHIFT TRIPLE MAC MUL',
  Memory: 'BIT REG RAM BANK COUNT DIV SERIAL',
  Displays: 'BAR CHAR DIGIT GLYPH SCREEN TEXT PANEL',
  Machines: 'LIGHTS DICE WATCH LOCK BEAT PAD BALL RALLY PADDLE COURT',
  Computer: 'CPU HEX CURSOR ASM CONTROL EDITOR',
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
export function atlas(db, current, load) {
  const map = $('map'),
    wins = db.wins
  const status = (l) => (wins[l.name] ? 'Complete' : missing(l, wins).length ? 'Later' : 'Ready')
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
  map.innerHTML = `<div class="maptop"><button id="return">← Workbench</button><h2>Level map</h2><small>${levels.filter((l) => wins[l.name]).length} / ${levels.length} complete</small><span class="spacer"></span><select id="jump" aria-label="Find level">${courseOrder.map((l) => `<option value="${l.name}">${l.title}</option>`).join('')}</select><button id="outMap">−</button><button id="fitMap">Fit</button><button id="inMap">+</button></div>
 <div id="atlas"><div id="panMap"><div id="graph"><svg width="1250" height="${height}">${edges}</svg>${headings}${levels.map((l) => `<button data-level="${l.index}" style="left:${pos[l.name].x - 87}px;top:${pos[l.name].y}px;--mark:var(--${wins[l.name] ? 'green' : missing(l, wins).length ? 'muted' : 'accent'})"><small>${l.name} · ${status(l)}</small><span>${l.title}</span>${db.lib[wins[l.name]] ? '<canvas></canvas>' : ''}</button>`).join('')}</div></div><section id="mapDetail"></section></div>`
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
    const d = db.drafts[l.index] || initial(l)
    const example = l.program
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
    const best = db.best?.[name]
    $('mapDetail').innerHTML =
      `<span class="badge">${category(name)} · ${status(l)}</span><h1>${l.title}</h1><p>${l.desc}</p><h3>Sample inputs → outputs</h3><p>${example}</p>${l.program ? '' : '<canvas id="solution"></canvas><small>' + (db.drafts[l.index] ? 'Current draft' : 'Starting layout') + '</small>'}
  <button id="openLevel" class="primary">${current === l ? 'Resume' : 'Open level'} →</button>
  ${best ? `<h3>Personal bests</h3><p>${best.area} tiles · ${best.gates} gates · depth ${best.depth}</p>` : ''}
  <h3>Suggested first</h3><p>${l.needs.map((k) => `<button data-parent="${k}">${k}${wins[k] ? ' ✓' : ''}</button>`).join('') || 'Start here'}</p><h3>Available chips</h3><p>NOT, Delay, Low, High, Lamp ${Object.keys(
    { ...db.extra, ...wins },
  )
    .filter((k) => !byName[k]?.program)
    .join(' · ')}</p>`
    if (!l.program) miniature($('solution'), layout(l, d, db.lib))
    $('openLevel').onclick = () => {
      map.hidden = true
      if (l !== current) load(l.index)
    }
    for (const b of map.querySelectorAll('[data-parent]'))
      b.onclick = () => focus(byName[b.dataset.parent], true)
  }
  for (const b of graph.querySelectorAll('button')) {
    const l = levels[b.dataset.level],
      c = db.lib[wins[l.name]]
    if (c) miniature(b.querySelector('canvas'), blueprint(c, db.lib))
    b.onclick = () => focus(l, false)
    b.ondblclick = () => $('openLevel').click()
  }
  $('jump').onchange = (e) => focus(byName[e.target.value], true)
  $('return').onclick = () => (map.hidden = true)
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
