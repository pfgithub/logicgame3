import {
  point,
  same,
  snap,
  coord,
  at,
  trace,
  initial,
  shape,
  pinMap,
  box,
  footprint,
  path,
  network,
  bundle,
  paint,
  hit,
} from './grid.mjs'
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
// Convert the original fixed terminals and one-driver wires once. Saved gate
// revisions keep their behavior, including old logic synthesized from NANDs.
if (!db.grid) {
  const old = db.drafts
  db.drafts = {}
  const order = [1, 2, 0, ...levels.slice(3).map((_, i) => i + 3)]
  if (Object.keys(old).length || Object.keys(lib).length) {
    lib.legacy = {
      name: 'Legacy',
      ins: ['A', 'B'],
      outs: ['Y'],
      table: [1, 1, 1, 0],
      shape: { w: 4, h: 4, ports: { A: point(-2, -1), B: point(-2, 1), Y: point(2, 0) } },
    }
    const convert = (spec, design) => {
      const grid = initial(spec)
      grid.nodes = design.nodes.map((n) => ({
        ...n,
        x: Math.round(n.x / 24),
        y: Math.round(n.y / 24),
        type: n.type === 'NAND' ? 'legacy' : n.type,
      }))
      for (const [k, v] of Object.entries(design.wires)) grid.traces.push(trace(v, k))
      grid.wires = design.wires
      return grid
    }
    for (const c of Object.values(lib))
      if (c.design) {
        c.design = convert(c, c.design)
        c.shape = footprint(c, c.design, lib)
      }
    if (db.wins.NOT) {
      let label = 'INVERT'
      while (db.extra[label]) label += '1'
      db.extra[label] = db.wins.NOT
      lib[db.wins.NOT].name = label
      delete db.wins.NOT
    }
    for (const [i, draft] of Object.entries(old)) {
      if (i === '0') {
        db.originalInverter = draft
        continue
      }
      db.drafts[order[i]] = convert(levels[order[i]], draft)
    }
    db.level = db.level ? order[db.level] : 0
  }
  db.grid = true
}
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
  tool = 'paint',
  width = 1,
  net,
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
  d = db.drafts[i] || initial(s, !i)
  width = 1

  bits = i ? 0 : 1
  undo = []
  redo = []
  sel = link = drag = null
  dialog.close()
  tools('paint')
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
  const inv = '<path d="M2 17h12m32 0h12M14 3l26 14-26 14Z"/><circle cx="44" cy="17" r="4"/>'
  const delay =
    '<path d="M2 17h13M45 17h13"/><rect x="15" y="3" width="30" height="28" rx="3"/><path d="M15 21l6 4-6 4"/><text x="30" y="22" stroke="none" fill="currentColor" text-anchor="middle" font-size="14">D</text>'
  const tiles = (types) =>
    types
      .map(
        (t) =>
          `<button draggable="true" data-type="${t}" title="${t === 'DELAY' ? 'Stores D for one tick' : chip(t)?.name || t}">${chip(t)?.design ? icon('cpu') : t === '0' || t === '1' ? icon('zap') : `<svg width="58" height="34" viewBox="0 0 60 34" stroke="currentColor" fill="none" stroke-linejoin="round" stroke-width="2">${t === 'NOT' ? inv : delay}</svg>`}${chip(t)?.name || (t === 'DELAY' ? 'Delay' : t.length === 1 ? 'Rail ' + t : t)}${lib[t] ? `<span class="chipsize">${lib[t].shape.w} × ${lib[t].shape.h}</span>` : ''}</button>`,
      )
      .join('')
  $('parts').innerHTML =
    `<h2>${icon('blocks')}Components</h2><div class="tiles">${tiles(['NOT', 'DELAY'])}${tiles(Object.values(available()))}</div><p>Drag or click to add</p><details><summary>${icon('zap')}Power rails<span class="spacer"></span>${icon('chevron-down')}</summary><div class="tiles">${tiles(['0', '1'])}</div></details>`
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
    pins = pinMap(s, d, lib)
    net = network(d, pins)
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
const pitch = 24
const clamp = (z) => Math.max(0.00001, Math.min(4, z))
const grid = (e) => {
  const p = mouse(e)
  return snap({ x: p.x / pitch, y: p.y / pitch })
}
function fit() {
  const f = footprint(s, d, lib)
  zoom = clamp(
    Math.min(
      1,
      (canvas.clientWidth - 48) / ((f.w + 4) * pitch),
      (canvas.clientHeight - 104) / ((f.h + 4) * pitch),
    ),
  )
  cx = -f.x * pitch
  cy = -f.y * pitch
  draw()
}
const selected = () => d.nodes.find((n) => n.id === sel)
function overlaps(map) {
  const occupied = new Set()
  for (const p of Object.values(map)) {
    if (occupied.has(coord(p))) return true
    occupied.add(coord(p))
  }
  return false
}
function add(type, p) {
  if (!Object.hasOwn(lib, type) && !Object.hasOwn(primitives, type) && !['0', '1'].includes(type)) return
  let i = 1
  while (d.nodes.some((n) => n.id === 'g' + i)) i++
  const n = { id: 'g' + i, type, ...(p || snap({ x: -cx / pitch, y: -cy / pitch })) }
  if (p && overlaps(pinMap(s, { ...d, nodes: [...d.nodes, n] }, lib)))
    return notice('Choose a position with separate pins.')
  if (!p) {
    const { w, h } = shape(n, lib)
    const occupied = d.nodes.map((m) => box(m, lib))
    for (const [id, v] of Object.entries(d.ports)) {
      const x = v.x + (s.ins.includes(id) ? -2 : 2)
      occupied.push({ left: x - 2, right: x + 2, top: v.y - 1, bottom: v.y + 1 })
    }
    const ox = n.x,
      oy = n.y
    // Search outward on both axes, including room for a channel between parts.
    const blocked = () =>
      occupied.some(
        (b) =>
          n.x + w / 2 >= b.left &&
          n.x - w / 2 <= b.right &&
          n.y + h / 2 >= b.top &&
          n.y - h / 2 <= b.bottom,
      )
    for (let j = 1; blocked(); j++) {
      const r = Math.ceil(j / 4)
      n.x = ox + [0, 0, r, -r][j % 4] * (w + 1)
      n.y = oy + [-r, r, 0, 0][j % 4] * (h + 1)
    }
  }
  change(() => d.nodes.push(n))
  sel = n.id
  const f = footprint(s, d, lib)
  if (
    (Math.abs(cx + f.x * pitch) + (f.w * pitch) / 2) * zoom > canvas.clientWidth / 2 - 15 ||
    (Math.abs(cy + f.y * pitch) + (f.h * pitch) / 2) * zoom > canvas.clientHeight / 2 - 50
  )
    fit()
  else draw()
}
function remove() {
  if (!sel) return
  change(() => {
    if (sel.startsWith('@')) d.traces.splice(+sel.slice(1), 1)
    else {
      d.nodes = d.nodes.filter((n) => n.id !== sel)
      d.traces = d.traces.filter(
        (t) => ![t.a, t.b].some((k) => typeof k === 'string' && k.startsWith(sel + '.')),
      )
    }
  })
}
on('remove', remove)
on('rotate', () => {
  const n = selected()
  if (n) {
    const r = ((n.r || 0) + 1) % 4
    const nodes = d.nodes.map((v) => (n === v ? { ...v, r } : v))
    if (overlaps(pinMap(s, { ...d, nodes }, lib)))
      return notice('Move the chip to leave room for rotation.')
    change(() => (n.r = r))
    sel = n.id
    draw()
  }
})
function tools(name) {
  tool = name
  link = drag = null
  for (const t of ['paint', 'select', 'pan', 'erase']) $(t).classList.toggle('active', t === name)
  for (const el of document.querySelectorAll('[data-width]'))
    el.classList.toggle('active', width === +el.dataset.width && tool === 'paint')
  canvas.dataset.tool = tool
}
for (const t of ['paint', 'select', 'pan', 'erase'])
  on(t, () => {
    tools(t)
    draw()
  })
for (const el of document.querySelectorAll('[data-width]'))
  el.onclick = () => {
    width = +el.dataset.width
    tools('paint')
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
const mouse = (e) => {
  const r = canvas.getBoundingClientRect()
  return {
    x: (e.clientX - r.left - r.width / 2) / zoom - cx,
    y: (e.clientY - r.top - r.height / 2) / zoom - cy,
  }
}
canvas.onwheel = (e) => {
  e.preventDefault()
  scale(zoom * (e.deltaY > 0 ? 1 / 1.12 : 1.12), mouse(e))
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
const line = (ps) => 'M' + ps.map((v) => v.x * pitch + ' ' + v.y * pitch).join('L')
function draw() {
  const result = vm?.run(bits) ?? 0
  pins = pinMap(s, d, lib)
  let bodies = '',
    ports = '',
    wires = '',
    dots = ''
  const high = (k) => net.drivers(k).some((v) => vm?.read(v))
  const scaleLabel = Math.min(5, Math.max(1, 0.65 / zoom))
  for (const [key, p] of Object.entries(d.ports)) {
    const input = s.ins.includes(key),
      i = (input ? s.ins : s.outs).indexOf(key)
    const value = ((input ? bits : result) >> i) & 1
    const x = p.x * pitch + (input ? -48 : 48),
      y = p.y * pitch
    const col = value ? blue : '#99a9bf'
    bodies += `<g data-terminal="${key}" class="node" transform="translate(${x} ${y})">`
    if (
      s.ins.length + s.outs.length <= 4 &&
      !Object.values(d.ports).some(
        (q) => q !== p && q.y < p.y && p.y - q.y < 3 && Math.abs(q.x - p.x) < 4,
      )
    )
      bodies += txt(0, -36, input ? 'INPUT' : 'OUTPUT', 11, '#64748b', 700).replace(
        '<text',
        '<text letter-spacing="1.5"',
      )
    bodies += rect(-48, -20, 96, 40, 9, 'white', col, 2)
    if (input)
      bodies +=
        txt(-24, 0, key, key.length > 3 ? 11 : 15) +
        `<g class="switch" data-bit="${i}">${rect(0, -12, 38, 24, 12, value ? blue : '#98a8be')}${circle(value ? 26 : 12, 0, 8.5, 'white')}${txt(value ? 10 : 28, 0, value, 11, 'white')}</g>`
    else
      bodies +=
        circle(-20, 0, 12, value ? blue : '#e6edf6') +
        txt(-20, 0, value, 13, value ? 'white' : '#62728b') +
        txt(19, 0, key, key.length > 3 ? 12 : 15)
    bodies += '</g>'
  }
  const terminals = bodies
  bodies = ''
  const custom = new Set(d.nodes.filter((n) => lib[n.type]).map((n) => n.id))
  for (const n of d.nodes) {
    const { id, type, x, y, r = 0 } = n,
      c = lib[type],
      f = shape(n, lib)
    const w = f.w * pitch,
      h = f.h * pitch
    bodies += `<g class="node" data-node="${id}" transform="translate(${x * pitch} ${y * pitch}) rotate(${r * 90})">`
    if (sel === id) bodies += rect(-w / 2 - 6, -h / 2 - 6, w + 12, h + 12, 11, '#2461ff0a', blue, 1.5)
    if (type === 'NOT') {
      bodies +=
        `<path d="M-48 0H-29M30 0H48" stroke="${ink}" stroke-width="3"/><path d="M-29 -24L16 0L-29 24Z" fill="#deebff" stroke="${ink}" stroke-width="2.5" stroke-linejoin="round"/>` +
        circle(23, 0, 7, 'white', ink, 2.5) +
        txt(-14, 0, '1', 13)
    } else if (type === 'DELAY') {
      bodies += rect(-44, -23, 88, 46, 8, '#e6efff', ink) + txt(0, 0, 'Delay', 14)
    } else if (!c) bodies += rect(-24, -18, 48, 36, 8, 'white', ink) + txt(0, 0, type)
    else {
      const size = Math.min(h * 0.28, w / (c.name.length + 2), 18 * scaleLabel * 2)
      bodies += rect(-w / 2, -h / 2, w, h, 9, '#edf3ff', '#758dbc', 2 * scaleLabel)
      // Draw a muted floor plan with the same internal geometry as the original board.
      if (c.design) {
        const internal = pinMap(c, c.design, lib)
        bodies += `<g opacity=".25" transform="translate(${-f.x * pitch} ${-f.y * pitch})">`
        for (const sub of c.design.nodes) {
          const b = box(sub, lib)
          bodies += rect(
            b.left * pitch + 2,
            b.top * pitch + 2,
            (b.right - b.left) * pitch - 4,
            (b.bottom - b.top) * pitch - 4,
            5,
            '#afc6fc',
            '#718ac6',
          )
        }
        if (c.design.traces.length < 800)
          bodies += `<path d="${c.design.traces.map((t) => line(path(t, internal))).join(' ')}" stroke="#738fc0" stroke-width="3" fill="none"/>`
        bodies += '</g>'
      }
      bodies += txt(0, 0, c.name, size, '#5871a0', 700)
    }
    bodies += '</g>'
  }
  for (const [i, t] of d.traces.entries()) {
    const route = line(path(t, pins)),
      col = high(t.a) ? blue : '#8095b3'
    wires += `<g class="wire ${sel === '@' + i ? 'selected' : ''}" data-wire="${i}" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${route}" stroke="transparent" stroke-width="17"/><path d="${route}" stroke="#fcfdff" stroke-width="8"/><path d="${route}" stroke="${col}" stroke-width="4"/></g>`
    for (const k of [t.a, t.b])
      if (typeof k !== 'string' && net.degree.get(coord(k)) !== 2)
        dots += circle(k.x * pitch, k.y * pitch, net.degree.get(coord(k)) > 2 ? 6 : 4, col)
  }
  for (const [k, p] of Object.entries(pins)) {
    const x = p.x * pitch,
      y = p.y * pitch
    const connected = net.degree.has(k),
      color = high(k) ? blue : connected ? gray : ink
    if (custom.has(p.owner)) {
      const side = p.source ? 1 : -1
      ports +=
        rect(x + (side > 0 ? 9 : -51), y - 10, 42, 20, 5, '#fcfdff') +
        txt(x + side * 30, y, p.name, 12, ink)
    }
    ports += `<g class="pin ${k === link ? 'hot' : ''}" data-pin="${k}"><title>${k} · ${p.source ? 'source' : 'input'}</title>${circle(x, y, 6.5, connected ? color : 'white', color, 2.5)}${rect(x - 11, y - 11, 22, 22, 0, 'transparent')}</g>`
  }
  const w = canvas.clientWidth / 2 + cx * zoom,
    h = canvas.clientHeight / 2 + cy * zoom
  $('scene').setAttribute('transform', `translate(${w} ${h}) scale(${zoom})`)
  if (
    !db.level &&
    tool === 'paint' &&
    !drag &&
    !link &&
    d.traces.length === 1 &&
    d.traces[0].a === 'A' &&
    d.traces[0].b === 'Y' &&
    pins.A.y === pins.Y.y &&
    pins.B.y > pins.A.y &&
    pins.B.x > pins.A.x &&
    pins.B.x < pins.Y.x
  ) {
    const x = pins.B.x * pitch,
      y = pins.A.y * pitch
    dots +=
      `<path d="M${x} ${pins.B.y * pitch - 14}V${y}" fill="none" stroke="#8bafff" stroke-width="2" stroke-dasharray="5 6"/>` +
      circle(x, y, 12, '#2461ff18', blue, 1) +
      circle(x, y, 5, 'white', blue)
  }
  $('scene').innerHTML =
    bodies +
    wires +
    terminals +
    '<g pointer-events="none">' +
    dots +
    '</g>' +
    ports +
    '<g id="preview" pointer-events="none"></g>'
  let step = pitch * zoom
  while (step < 9) step *= 4
  $('stage').style.backgroundSize = step + 'px ' + step + 'px'
  $('stage').style.backgroundPosition = w - step / 2 + 'px ' + (h - step / 2) + 'px'
  $('zoom').textContent = +(zoom * 100).toPrecision(3) + '%'
  $('time').innerHTML = icon('clock-3') + ' T = ' + time
  $('guide').innerHTML =
    icon('mouse-pointer-click') +
    (sel
      ? 'Delete selection' + (selected() ? ' · R to rotate' : '')
      : link
        ? 'Choose an endpoint · Esc to cancel'
        : {
            paint:
              width === 1
                ? 'Drag to paint · End on a wire to join'
                : 'Drag between first pins to paint ' + width + ' wires',
            erase: 'Drag across wires to erase',
            pan: 'Drag to pan',
            select: 'Drag parts or select a wire',
          }[tool])
  $('count').textContent = ((f) =>
    f.w + ' × ' + f.h + ' grid · ' + d.traces.length + ' wire' + (d.traces.length === 1 ? '' : 's'))(
    footprint(s, d, lib),
  )
  $('remove').disabled = !sel
  $('rotate').disabled = !selected()
  $('undo').disabled = !undo.length
  $('redo').disabled = !redo.length
  $('screen').hidden = s.name !== 'TEXT'
  $('screen').textContent = [0, 8, 16, 24]
    .map((i) => String.fromCharCode((result >> i) & 255 || 32))
    .join('')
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
    lib[id] = { ...c, shape: footprint(s, d, lib), design: structuredClone(d) }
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
        lib[key] = {
          shape: footprint(s, d, lib),
          name,
          ins: s.ins,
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
<p><strong>Paint wires.</strong> Drag from a pin or grid point. Turn as you drag to route a wire, or click two endpoints. Finish on another wire to join. A junction dot means signals combine with OR. Cross without stopping to keep signals separate.</p>
<p><strong>Wire a bus.</strong> Choose 2, 4 or 8 and drag between the first pins of two banks. The preview matches neighboring pins down a column or across a row. Press 1 for single wires.</p>
<p><strong>Arrange.</strong> Drag any terminal or chip. Click a switch to toggle it. Press R to rotate a selected chip. Middle-drag to pan, scroll to zoom and use Fit to see the board. Right-drag erases wires. Ctrl Z undoes a stroke.</p>
<p><strong>Build up.</strong> Run tests to save a solution or save a custom chip in My chips. Each chip keeps its board dimensions and pin layout. Blue means 1. NOT flips a signal. Delay stores a bit on each tick. Space advances one tick and Shift-click Tick runs 1,000.</p>`,
  ),
)
function endpoint(p) {
  return Object.keys(pins).find((k) => same(pins[k], p)) || p
}
function under(p) {
  for (let i = d.traces.length - 1; i >= 0; i--) if (hit(path(d.traces[i], pins), p)) return i
  return -1
}
function preview(p) {
  const el = $('preview')
  if (!el || tool !== 'paint' || (drag && !drag.wire)) return
  const start = drag?.wire || link
  const target = endpoint(p)
  const strokes = start ? bundle(start, target, pins, width, drag?.turns || []) : []
  el.innerHTML =
    strokes
      .map(
        (t) =>
          `<path d="${line(path(t, pins))}" stroke="${blue}" stroke-width="4" stroke-linejoin="round" opacity=".75" stroke-dasharray="7 5" fill="none"/>` +
          circle(at(t.b, pins).x * pitch, at(t.b, pins).y * pitch, 5, 'white', blue),
      )
      .join('') + circle(p.x * pitch, p.y * pitch, under(p) >= 0 ? 7 : 4, '#b8ceff', blue)
}
function erase(p) {
  const i = under(p)
  if (i < 0) return
  d.traces.splice(i, 1)
  drag.changed = true
  net = network(d, pins)
  draw()
}
canvas.ondragover = (e) => e.preventDefault()
canvas.ondrop = (e) => {
  e.preventDefault()
  add(e.dataTransfer.getData('text/plain'), grid(e))
}
canvas.oncontextmenu = (e) => e.preventDefault()
canvas.onpointerdown = (e) => {
  if (drag) return
  e.preventDefault()
  canvas.setPointerCapture(e.pointerId)
  const target = e.target.closest('[data-node],[data-terminal],[data-pin],[data-wire]')?.dataset || {}
  const p = grid(e)
  sel = null
  if (tool === 'pan' || e.button === 1) {
    drag = { pan: mouse(e) }
    link = null
  } else if (e.button === 2 || tool === 'erase') {
    drag = { erase: true, before: structuredClone(d), last: p }
    link = null
    erase(p)
  } else if (link || target.pin) {
    const a = link || target.pin
    drag = { wire: a, p: at(a, pins), last: at(a, pins), turns: [], click: !!link }
    link = null
  } else if (target.terminal || target.node) {
    const obj = target.terminal ? d.ports[target.terminal] : d.nodes.find((n) => n.id === target.node)
    sel = target.node || null
    drag = {
      obj,
      p,
      before: structuredClone(d),
      origin: { ...obj },
      bit: e.target.closest('[data-bit]')?.dataset.bit,
    }
  } else if (tool === 'select') {
    if (target.wire !== undefined) sel = '@' + target.wire
    else drag = { pan: mouse(e) }
  } else {
    const a = endpoint(p)
    drag = { wire: a, p, last: p, turns: [] }
  }
  draw()
}
canvas.onpointermove = (e) => {
  const p = grid(e)
  if (drag?.pan) {
    const now = mouse(e)
    cx += now.x - drag.pan.x
    cy += now.y - drag.pan.y
    draw()
  } else if (drag?.obj) {
    drag.obj.x = drag.origin.x + p.x - drag.p.x
    drag.obj.y = drag.origin.y + p.y - drag.p.y
    drag.changed = !same(drag.obj, drag.origin)
    draw()
  } else if (drag?.erase) {
    const { last } = drag,
      steps = Math.max(Math.abs(p.x - last.x), Math.abs(p.y - last.y))
    for (let i = 1; i <= steps; i++)
      erase(snap(point(last.x + ((p.x - last.x) * i) / steps, last.y + ((p.y - last.y) * i) / steps)))
    drag.last = p
  } else {
    if (drag?.wire && !same(drag.last, p) && !drag.click && width === 1) {
      // Ignore one-cell hand jitter. Lock a bend once the new leg is two cells long.
      const from = drag.turns.at(-1) || drag.p
      const dx = Math.abs(p.x - from.x),
        dy = Math.abs(p.y - from.y)
      if (!drag.axis) drag.axis = dx >= dy ? 'x' : 'y'
      if (dx >= 2 && dy >= 2) {
        drag.turns.push(drag.axis === 'x' ? point(drag.last.x, from.y) : point(from.x, drag.last.y))
        drag.axis = drag.axis === 'x' ? 'y' : 'x'
      }
      drag.last = p
    }
    preview(p)
  }
}
canvas.onpointerup = (e) => {
  const a = drag
  drag = null
  if (!a) return
  if (a.wire) {
    const p = grid(e)
    if (same(p, a.p)) {
      if (!a.click) link = a.wire
      draw()
      return
    }
    const strokes = bundle(a.wire, endpoint(p), pins, width, a.turns)
    change(() => paint(d, pins, strokes))
  } else if (a.changed) {
    if (a.obj && overlaps(pins)) {
      d = a.before
      update()
      notice('Pins need separate grid points.')
      return
    }
    undo.push(a.before)
    if (undo.length > 80) undo.shift()
    redo = []
    if (a.erase) update()
    else {
      save()
      draw()
    }
  } else if (a.bit !== undefined) {
    bits ^= 1 << a.bit
    truth()
    draw()
  }
}
function cancel() {
  if (drag?.before) {
    d = drag.before
    pins = pinMap(s, d, lib)
    net = network(d, pins)
  }
  sel = link = drag = null
  draw()
}
canvas.onpointercancel = cancel
canvas.onpointerleave = () => {
  if (!drag) $('preview').innerHTML = ''
}
window.onkeydown = (e) => {
  if (dialog.open) return
  if (e.key === 'Escape') cancel()
  if (drag) return
  if (['Delete', 'Backspace'].includes(e.key)) $('remove').click()
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault()
    $(e.shiftKey ? 'redo' : 'undo').click()
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (e.code === 'Space') {
    e.preventDefault()
    $('tick').click()
  }
  const button = { h: 'pan', v: 'select', w: 'paint', e: 'erase', r: 'rotate' }[e.key]
  if (button) $(button).click()
  if (['1', '2', '4', '8'].includes(e.key))
    document.querySelector('[data-width="' + e.key + '"]').click()
}
load(db.level)
new ResizeObserver(fit).observe(canvas)
