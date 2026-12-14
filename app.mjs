import { compile, verify, primitives } from './engine.mjs'
import { levels } from './levels.mjs'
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
const db = (await new Promise((resolve) => {
  if (!storage) return resolve(null)
  const req = storage.transaction('game').objectStore('game').get('progress')
  req.onsuccess = () => resolve(req.result)
  req.onerror = () => resolve(null)
})) || { level: 0, drafts: {}, lib: {}, wins: {}, serial: 0 }
const lib = db.lib,
  dialog = document.querySelector('dialog'),
  canvas = $('canvas')
const modal = (title, body) => {
  dialog.querySelector('h2').textContent = title
  dialog.querySelector('article').innerHTML = body
  if (!dialog.open) dialog.showModal()
}
on('close', () => dialog.close())
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
const pad = (x) => String(x).padStart(2, '0')
db.extra ??= {}
const available = () => ({ ...db.wins, ...db.extra })
const chip = (t) => primitives[t] || lib[t]
let s,
  d,
  vm,
  bits,
  time,
  zoom = 1,
  cx = 0,
  cy = 0,
  sel,
  link,
  drag,
  hand,
  undo = [],
  redo = [],
  pins = {}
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
  tx.objectStore('game').put(db, 'progress')
}
function load(i) {
  db.level = i
  s = levels[i]
  d =
    db.drafts[i] ||
    (!i
      ? { nodes: [{ id: 'g1', type: 'NAND', x: 0, y: 0 }], wires: { 'g1.A': 'A' } }
      : { nodes: [], wires: {} })
  bits = i ? 0 : 1
  undo = []
  redo = []
  sel = link = drag = null
  dialog.close()
  tools(false)
  sidebar()
  update()
  fit()
}
function sidebar() {
  const i = db.level
  $('mission').innerHTML =
    `<div class="row"><span class="badge">Level ${pad(i + 1)} / ${levels.length}</span>${db.wins[s.name] ? icon('check') : ''}<span class="spacer"></span><button id="prev" title="Previous level">${icon('chevron-left')}</button><button id="next" title="Next level">${icon('chevron-right')}</button></div>
 <h1>${s.title}</h1><p>${s.desc}</p><div id="truth"></div>
 <details><summary>${icon('lightbulb')}Show hint<span class="spacer"></span>${icon('chevron-down')}</summary><p>${s.hint}</p></details>`
  $('prev').disabled = !i
  $('next').disabled = i === levels.length - 1
  on('prev', () => load(i - 1))
  on('next', () => load(i + 1))
  const nand =
    '<path d="M3 10h11M3 24h11M46 17h11"/><path d="M14 3h12a14 14 0 0 1 0 28H14Z"/><circle cx="44" cy="17" r="4"/>'
  const delay =
    '<path d="M2 17h13M45 17h13"/><rect x="15" y="3" width="30" height="28" rx="3"/><path d="M15 21l6 4-6 4"/><text x="30" y="22" stroke="none" fill="currentColor" text-anchor="middle" font-size="14">D</text>'
  const tiles = (types) =>
    types
      .map(
        (t) =>
          `<button draggable="true" data-type="${t}" title="${t === 'DELAY' ? 'Stores D for one tick' : chip(t)?.name || t}">${chip(t)?.design ? icon('cpu') : t === '0' || t === '1' ? icon('zap') : `<svg width="58" height="34" viewBox="0 0 60 34" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="2">${t === 'NAND' ? nand : delay}</svg>`}${chip(t)?.name || (t === 'DELAY' ? 'Delay' : t.length === 1 ? 'Rail ' + t : t)}</button>`,
      )
      .join('')
  $('parts').innerHTML =
    `<h2>${icon('blocks')}Components</h2><div class="tiles">${tiles(['NAND', 'DELAY'])}${tiles(Object.values(available()))}</div><p>Drag or click to add</p><details><summary>${icon('zap')}Power rails<span class="spacer"></span>${icon('chevron-down')}</summary><div class="tiles">${tiles(['0', '1'])}</div></details>`
  for (const el of document.querySelectorAll('[data-type]')) {
    el.onclick = () => add(el.dataset.type)
    el.ondragstart = (e) => e.dataTransfer.setData('text/plain', el.dataset.type)
  }
}
function truth() {
  if (s.step || s.ins.length > 3) {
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
function notice(msg = '') {
  $('toast').hidden = !msg
  $('toast').textContent = msg
}
on('toast', () => notice())
function update() {
  vm = null
  time = 0
  notice()
  try {
    vm = compile(s, d, lib, false)
  } catch (e) {
    notice(e.message)
  }
  save()
  truth()
  draw()
}
function change(f) {
  undo.push(structuredClone(d))
  if (undo.length > 80) undo.shift()
  redo = []
  f()
  link = sel = null
  update()
}
function historyMove(a, b) {
  if (a.length) {
    b.push(d)
    d = a.pop()
    sel = link = null
    update()
  }
}
on('undo', () => historyMove(undo, redo))
on('redo', () => historyMove(redo, undo))
function add(type, p) {
  if (!chip(type) && !['0', '1'].includes(type)) return
  let i = 1
  while (d.nodes.some((n) => n.id === 'g' + i)) i++
  const n = { id: 'g' + i, type, x: p ? snap(p.x) : snap(-cx), y: p ? snap(p.y) : snap(-cy) }
  if (!p && !collapsed())
    while (d.nodes.some((v) => Math.abs(v.x - n.x) < 150 && Math.abs(v.y - n.y) < 110)) n.y += 130
  change(() => d.nodes.push(n))
  sel = n.id
  if (!p && Math.abs((n.y + cy) * zoom) > canvas.clientHeight / 2 - 90) fit()
  draw()
}
on('remove', () => {
  if (!sel) return
  change(() => {
    if (sel.startsWith('@')) delete d.wires[sel.slice(1)]
    else {
      d.nodes = d.nodes.filter((n) => n.id !== sel)
      for (const [k, v] of Object.entries(d.wires))
        if ([k, v].some((x) => x.startsWith(sel + '.'))) delete d.wires[k]
    }
  })
})
function tools(h) {
  hand = h
  link = null
  $('pan').classList.toggle('active', h)
  $('select').classList.toggle('active', !h)
  canvas.style.cursor = h ? 'grab' : 'default'
}
on('pan', () => {
  tools(true)
  draw()
})
on('select', () => {
  tools(false)
  draw()
})
const snap = (x) => Math.round(x / 10) * 10,
  clamp = (z) => Math.max(0.05, Math.min(3, z))
// A very large netlist uses the same executor with a collapsed interface.
const collapsed = () => d.nodes.length > 700
const visibleNodes = () => (collapsed() ? [] : d.nodes)
const spacing = (n) => (n > 12 ? 36 : n > 6 ? 66 : 88)
function fit() {
  let x1 = -360,
    x2 = 360,
    y1 = -Math.max(...[s.ins, s.outs].map((a) => (a.length * spacing(a.length)) / 2)) - 40,
    y2 = -y1
  for (const n of visibleNodes()) {
    const c = chip(n.type),
      h = c ? Math.max(c.ins.length, c.outs.length) * 14 + 44 : 30
    x1 = Math.min(x1, -Math.abs(n.x) - 280)
    x2 = Math.max(x2, Math.abs(n.x) + 280)
    y1 = Math.min(y1, n.y - h)
    y2 = Math.max(y2, n.y + h)
  }
  zoom = clamp(
    Math.min(1, (canvas.clientWidth - 12) / (x2 - x1), (canvas.clientHeight - 86) / (y2 - y1)),
  )
  cx = -(x1 + x2) / 2
  cy = -(y1 + y2) / 2
  draw()
}
function scale(z, p = { x: -cx, y: -cy }) {
  z = clamp(z)
  cx = ((p.x + cx) * zoom) / z - p.x
  cy = ((p.y + cy) * zoom) / z - p.y
  zoom = z
  draw()
}
on('fit', fit)
on('minus', () => scale(zoom / 1.2))
on('plus', () => scale(zoom * 1.2))
on('zoom', () => scale(1))
const point = (e) => {
  const r = canvas.getBoundingClientRect()
  return {
    x: (e.clientX - r.left - r.width / 2) / zoom - cx,
    y: (e.clientY - r.top - r.height / 2) / zoom - cy,
  }
}
canvas.onwheel = (e) => {
  e.preventDefault()
  scale(zoom * (e.deltaY > 0 ? 1 / 1.12 : 1.12), point(e))
}
const blue = '#2461ff',
  ink = '#24354f',
  gray = '#8292aa'
const txt = (x, y, t, size = 14, color = ink, weight = 600) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="middle" dominant-baseline="central">${t}</text>`
const rect = (x, y, w, h, r, fill, stroke = 'none', sw = 2) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
const circle = (x, y, r, fill, stroke = 'none', sw = 2) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`
const route = (a, b) => {
  const m = (a.x + b.x) / 2,
    r = Math.min(10, Math.abs(b.y - a.y) / 2, Math.abs(m - a.x) / 2),
    v = Math.sign(b.y - a.y)
  if (b.x < a.x + 30) {
    let y = (a.y + b.y) / 2 + (Math.abs(a.y - b.y) < 60 ? 85 : 0)
    return `M${a.x} ${a.y}h26V${y}H${b.x - 26}V${b.y}H${b.x}`
  }
  return `M${a.x} ${a.y}H${m - r}q${r} 0 ${r} ${v * r}V${b.y - v * r}q0 ${v * r} ${r} ${v * r}H${b.x}`
}
function draw() {
  const result = vm?.run(bits) ?? 0
  const used = collapsed() ? new Set() : new Set(Object.values(d.wires))
  pins = {}
  let bodies = '',
    ports = '',
    wires = ''
  function pin(key, x, y, source) {
    const signal = source ? key : d.wires[key],
      high = signal && vm?.read(signal)
    pins[key] = { x, y, source, high }
    const col = high ? blue : signal ? gray : ink
    ports += `<g class="pin ${key === link ? 'hot' : ''}" data-pin="${key}"><title>${key} · ${source ? 'source' : 'input'}</title>${circle(x, y, 7, signal && (source ? used.has(key) : true) ? col : 'white', col, 2.5)}${rect(x - 14, y - 14, 28, 28, 0, 'transparent')}</g>`
  }
  const extent = visibleNodes().reduce((a, n) => Math.max(a, Math.abs(n.x) + 200), 280)
  for (const input of [true, false]) {
    const names = input ? s.ins : s.outs
    names.forEach((name, i) => {
      const x = input ? -extent : extent,
        y = (i - (names.length - 1) / 2) * spacing(names.length),
        high = ((input ? bits : result) >> i) & 1
      if (!input && names.length > 6) {
        bodies +=
          rect(x - 57, y - 16, 114, 32, 6, 'white', high ? blue : gray, 1.5) +
          txt(x - 22, y, high, 14, high ? blue : gray) +
          txt(x + 20, y, name)
        pin(name, x - 57, y, false)
        return
      }
      bodies += `<g transform="translate(${x} ${y})">${txt(0, -46, input ? 'INPUT' : 'OUTPUT', 11, '#71819a', 700).replace('<text', '<text letter-spacing="1.4"')}${rect(-57, -29, 114, 58, 12, 'white', high ? blue : '#a2aec0', 2)}`
      if (input)
        bodies += `<g class="switch" data-bit="${i}">${txt(-32, 0, name, 17)}${rect(-9, -14, 49, 28, 14, high ? blue : '#aab5c6')}${circle(high ? 26 : 5, 0, 10, 'white')}${txt(high ? 4 : 27, 0, high, 12, 'white')}${rect(-56, -28, 112, 56, 12, 'transparent')}</g>`
      else
        bodies +=
          circle(-20, 0, 15, high ? blue : '#e8edf4', high ? blue : '#c6d0de', 1.5) +
          txt(-20, 0, high, 14, high ? 'white' : '#65758c') +
          txt(23, 0, name, 17)
      bodies += '</g>'
      pin(name, x + (input ? 57 : -57), y, input)
    })
  }
  if (collapsed()) {
    bodies +=
      rect(-140, -55, 280, 110, 10, '#e6efff', ink, 2) +
      txt(0, -12, d.nodes.length + ' components', 18) +
      txt(0, 17, 'Edit in the wiring editor', 14)
  }
  for (const { type, id, x, y } of visibleNodes()) {
    const c = chip(type),
      h = c ? Math.max(88, Math.max(c.ins.length, c.outs.length) * 28 + 40) : 48
    bodies += `<g class="node" data-node="${id}" transform="translate(${x} ${y})">`
    if (sel === id) bodies += rect(-90, -h / 2 - 12, 180, h + 24, 12, '#2461ff09', blue, 1.5)
    if (type === 'NAND') {
      bodies +=
        `<path d="M-74 -24H-52M-74 24H-52M62 0H78" fill="none" stroke="${ink}" stroke-width="3"/><path d="M-52 -48H-4A48 48 0 0 1 -4 48H-52Z" fill="#e6efff" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/>` +
        circle(53, 0, 9, 'white', ink, 3) +
        txt(-9, 0, 'NAND', 17, ink, 700)
      pin(id + '.A', x - 74, y - 24, false)
      pin(id + '.B', x - 74, y + 24, false)
      pin(id + '.Y', x + 78, y, true)
    } else if (!c) {
      bodies += rect(-32, -22, 64, 44, 8, 'white', ink) + txt(0, 0, type)
      pin(id + '.Y', x + 32, y, true)
    } else {
      bodies +=
        rect(-70, -h / 2, 140, h, 10, '#e6efff', ink, 2.5) + txt(0, -h / 2 + 18, c.name || 'Delay', 14)
      for (const out of [false, true]) {
        const names = out ? c.outs : c.ins
        names.forEach((name, i) => {
          const py = 13 + (i - (names.length - 1) / 2) * 28
          bodies += txt(out ? 42 : -42, py, name, 12)
          pin(id + '.' + name, x + (out ? 70 : -70), y + py, out)
        })
      }
    }
    bodies += '</g>'
  }
  for (const [to, from] of collapsed() ? [] : Object.entries(d.wires)) {
    let a = pins[from],
      b = pins[to]
    if (!a || !b) continue
    const path = route(a, b)
    wires += `<g class="wire ${sel === '@' + to ? 'selected' : ''}" data-wire="${to}" fill="none"><path d="${path}" stroke="transparent" stroke-width="16"/><path d="${path}" stroke="${a.high ? blue : gray}" stroke-width="3.5"/></g>`
  }
  const w = canvas.clientWidth / 2 + cx * zoom,
    h = canvas.clientHeight / 2 + cy * zoom
  $('scene').setAttribute('transform', `translate(${w} ${h}) scale(${zoom})`)
  $('scene').innerHTML =
    wires +
    bodies +
    ports +
    '<path id="ghost" stroke="' +
    blue +
    '" fill="none" stroke-width="3" stroke-dasharray="6 4" pointer-events="none"/>'
  $('stage').style.backgroundSize = 20 * zoom + 'px ' + 20 * zoom + 'px'
  $('stage').style.backgroundPosition = w - 10 * zoom + 'px ' + (h - 10 * zoom) + 'px'
  $('zoom').textContent = Math.round(zoom * 100) + '%'
  $('time').innerHTML = icon('clock-3') + ' T = ' + time
  $('guide').innerHTML =
    icon('mouse-pointer-click') +
    (collapsed()
      ? 'Large circuit · Use the code button to edit'
      : link
        ? 'Select the other pin · Esc to cancel'
        : sel
          ? 'Press Delete to remove selection'
          : hand
            ? 'Drag to pan the workbench'
            : 'Click two pins to connect them')
  const n = d.nodes.length,
    m = Object.keys(d.wires).length
  $('count').textContent =
    n + ' component' + (n === 1 ? '' : 's') + ' · ' + m + ' wire' + (m === 1 ? '' : 's')
  $('remove').disabled = !sel
  $('undo').disabled = !undo.length
  $('redo').disabled = !redo.length
  $('screen').hidden = s.name !== 'TEXT'
  $('screen').textContent = [0, 8, 16, 24].map((i) => String.fromCharCode((result >> i) & 255)).join('')
}
function connect(a, b) {
  if (pins[a].source === pins[b].source) {
    link = b
    draw()
    return
  }
  if (!pins[a].source) [a, b] = [b, a]
  change(() => (d.wires[b] = a))
}
canvas.ondragover = (e) => e.preventDefault()
canvas.ondrop = (e) => {
  e.preventDefault()
  const t = e.dataTransfer.getData('text/plain')
  if (Object.hasOwn(primitives, t) || Object.hasOwn(lib, t) || ['0', '1'].includes(t)) add(t, point(e))
}
canvas.onpointerdown = (e) => {
  if (e.button === 2) return
  e.preventDefault()
  canvas.setPointerCapture(e.pointerId)
  const target = e.target.closest('[data-node],[data-pin],[data-wire],[data-bit]')?.dataset || {}
  const p = point(e)
  sel = null
  drag = null
  if (hand || e.button === 1) drag = { pan: p }
  else if (target.bit !== undefined) {
    bits ^= 1 << target.bit
    truth()
    link = null
  } else if (target.pin && !collapsed()) {
    if (link && link !== target.pin) return connect(link, target.pin)
    link = target.pin
    drag = { pin: link }
  } else {
    link = null
    if (target.node) {
      sel = target.node
      drag = { node: d.nodes.find((n) => n.id === sel), p, before: structuredClone(d) }
    } else if (target.wire) sel = '@' + target.wire
    else drag = { pan: p }
  }
  draw()
}
canvas.onpointermove = (e) => {
  const p = point(e)
  if (drag?.pan) {
    cx += p.x - drag.pan.x
    cy += p.y - drag.pan.y
    draw()
  } else if (drag?.node) {
    const n = drag.node,
      v = drag.before.nodes.find((x) => x.id === n.id)
    n.x = snap(v.x + p.x - drag.p.x)
    n.y = snap(v.y + p.y - drag.p.y)
    drag.moved = true
    draw()
  } else if (link) {
    const a = pins[link]
    $('ghost').setAttribute('d', a.source ? route(a, p) : route(p, a))
  }
}
canvas.onpointerup = (e) => {
  const last = drag
  drag = null
  if (last?.pin) {
    const p = point(e),
      b = Object.keys(pins).find((k) => Math.hypot(p.x - pins[k].x, p.y - pins[k].y) < 16)
    if (b && last.pin !== b) connect(last.pin, b)
  } else if (last?.moved) {
    undo.push(last.before)
    redo = []
    save()
    draw()
  }
}
canvas.onpointercancel = () => {
  drag = link = null
  draw()
}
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
on('test', () => {
  try {
    const c = verify(s, d, lib)
    const id = 'c' + ++db.serial
    lib[id] = { ...c, design: structuredClone(d) }
    db.wins[s.name] = id
    save()
    sidebar()
    notice()
    modal(
      'Level complete',
      `<p>${s.step ? 'Passed 1,024 clock cycles.' : 'Passed all ' + 2 ** s.ins.length + ' input combinations.'} Your ${s.name} chip is now in My chips and the component palette.</p><button class="primary" id="continue">${db.level === levels.length - 1 ? 'View levels' : 'Next level'} ${icon('arrow-right')}</button>`,
    )
    on('continue', () => (db.level === levels.length - 1 ? course() : load(db.level + 1)))
  } catch (e) {
    notice(e.message)
  }
})
function course() {
  modal(
    'Levels · ' + Object.keys(db.wins).length + ' / ' + levels.length + ' complete',
    '<div class="cards">' +
      levels
        .map(
          (v, i) =>
            `<button data-level="${i}" class="${i === db.level ? 'active' : ''}"><span class="badge">${pad(i + 1)}</span>${v.title}<span class="spacer"></span>${db.wins[v.name] ? icon('check') : ''}</button>`,
        )
        .join('') +
      '</div>',
  )
  for (const b of dialog.querySelectorAll('[data-level]')) b.onclick = () => load(+b.dataset.level)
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
                `<button data-chip="${k}">${lib[k].name}<span class="spacer"></span>${lib[k].ins.length} inputs · ${lib[k].outs.length} outputs ${icon('plus')}</button>`,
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
            'NAND',
            'DELAY',
            ...levels.map((l) => l.name),
            ...Object.keys(db.extra),
          ].includes(name)
        )
          throw Error('This name is already in use.')
        const machine = compile(s, d, lib)
        const table =
          !machine.state && s.ins.length <= 10
            ? Array.from({ length: 2 ** s.ins.length }, (_, i) => machine.run(i))
            : null
        const key = 'c' + ++db.serial
        db.extra[name] = key
        lib[key] = { name, ins: s.ins, outs: s.outs, design: structuredClone(d), table }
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
<p><strong>Wire a circuit.</strong> Click or drag between two pins. A source can feed many inputs. Reconnect an input to replace its wire. Blue means 1. Open inputs preview as 0 and must be wired before testing.</p>
<p><strong>Explore.</strong> Toggle the input switches. The highlighted truth table row shows the target. Tick (Space) samples all delays at once. Shift-click Tick to run 1,000 cycles. Reset clears storage. Wire feedback through a delay.</p>
<p><strong>Edit.</strong> Drag components to move them. Select a wire or chip and press Delete. Use Ctrl Z to undo, Esc to cancel wiring, and the wheel to zoom. Drag empty space to pan.</p>
<p><strong>Build up.</strong> Run tests to save your chip. Reuse it from Components or My chips. A new solution replaces the palette version. Previous placements stay intact. The code button opens a bulk wiring editor.</p>`,
  ),
)
on('code', () => {
  const types = { NAND: 'NAND', DELAY: 'DELAY', LOW: '0', HIGH: '1', ...available() }
  const lines = d.nodes
    .map((n) => {
      const c = chip(n.type),
        t = c?.name
          ? available()[c.name] === n.type
            ? c.name
            : n.type
          : n.type === '0'
            ? 'LOW'
            : n.type === '1'
              ? 'HIGH'
              : n.type
      return (
        n.id +
        ' = ' +
        t +
        '(' +
        (c?.ins || []).map((k) => d.wires[n.id + '.' + k] || '_').join(', ') +
        ')'
      )
    })
    .concat(s.outs.map((k) => k + ' = ' + (d.wires[k] || '_')))
  modal(
    'Edit wiring',
    `<p>Inputs ${s.ins.join(', ')} · Outputs ${s.outs.join(', ')}<br>Use one assignment per line. Example <code>g1 = NAND(${s.ins[0]}, ${s.ins[0]})</code> then <code>${s.outs[0]} = g1.Y</code>. Use _ for open pins. Forward references work.</p>
 <details><summary>Pin reference ${icon('chevron-down')}</summary><p>${Object.entries(types)
   .map(
     ([name, t]) =>
       name + '(' + (chip(t)?.ins || []).join(', ') + ') → ' + (chip(t)?.outs || ['Y']).join(', '),
   )
   .join('<br>')}</p></details>
 <textarea spellcheck="false"></textarea><div id="error"></div><button class="primary" id="apply">Apply wiring</button>`,
  )
  const area = dialog.querySelector('textarea')
  area.value = lines.join('\n')
  on('apply', () => {
    try {
      const nodes = [],
        wires = {},
        sources = new Set(s.ins),
        names = new Set([...s.ins, ...s.outs])
      const wire = (a, b) => {
        if (b !== '_') wires[a] = b
      }
      const defined = new Set(),
        oldNodes = new Map(d.nodes.map((n) => [n.id, n]))
      for (const raw of area.value.split('\n')) {
        const l = raw.replace(/\s/g, '')
        if (!l) continue
        const m = l.match(/^([a-zA-Z]\w*)=(\w+(?:\.\w+)?)(?:\(([^()]*)\))?$/)
        if (!m) throw Error('Invalid line ' + raw)
        const [, id, kind, args] = m
        if (defined.has(id)) throw Error('Duplicate ' + id)
        defined.add(id)
        if (args === undefined) {
          if (!s.outs.includes(id)) throw Error('Unknown output ' + id)
          wire(id, kind)
          continue
        }
        if (names.has(id)) throw Error('Reserved name ' + id)
        const type = Object.hasOwn(types, kind) ? types[kind] : Object.hasOwn(lib, kind) ? kind : null
        if (!type) throw Error('Unknown component ' + kind)
        const c = chip(type) || { ins: [], outs: ['Y'] },
          a = args ? args.split(',') : []
        if (a.length !== c.ins.length) throw Error(kind + ' needs ' + c.ins.length + ' inputs')
        c.ins.forEach((k, i) => wire(id + '.' + k, a[i]))
        c.outs.forEach((k) => sources.add(id + '.' + k))
        const old = oldNodes.get(id)
        nodes.push({
          id,
          type,
          x: old?.x ?? (nodes.length % 2) * 190 - 95,
          y: old?.y ?? Math.ceil(nodes.length / 2) * (nodes.length % 2 ? 1 : -1) * 160,
        })
      }
      for (const v of Object.values(wires)) if (!sources.has(v)) throw Error('Unknown source ' + v)
      const count = nodes.length
      if (count <= 700 && count > 1 && !d.nodes.length) {
        const cols = count > 6 ? 4 : 2,
          rows = Math.ceil(count / cols)
        const height =
          Math.max(
            ...nodes.map((n) => Math.max(chip(n.type)?.ins.length || 0, chip(n.type)?.outs.length || 0)),
          ) *
            28 +
          100
        nodes.forEach((n, i) => {
          n.x = ((i % cols) - (cols - 1) / 2) * 190
          n.y = (Math.floor(i / cols) - (rows - 1) / 2) * height
        })
      }
      change(() => (d = { nodes, wires }))
      dialog.close()
      fit()
    } catch (e) {
      $('error').textContent = e.message
    }
  })
})
window.onkeydown = (e) => {
  if (dialog.open) return
  if (e.key === 'Escape') {
    link = sel = drag = null
    draw()
  }
  if (['Delete', 'Backspace'].includes(e.key)) $('remove').click()
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    $(e.shiftKey ? 'redo' : 'undo').click()
  }
  if (e.code === 'Space') {
    e.preventDefault()
    $('tick').click()
  }
  if (e.key === 'h') $('pan').click()
  if (e.key === 'v') $('select').click()
}
load(db.level)
new ResizeObserver(fit).observe(canvas)
