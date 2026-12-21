import { dirs, bridge, key, unpack, side, chipTile } from './grid.mjs'
let dark,
  blue = '#245ffd',
  ink = '#203353',
  off = '#879bb8'
const tau = Math.PI * 2
export function rgba(hex) {
  const h = hex.replace('#', '')
  const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255
  return [n(0), n(2), n(4), h.length >= 8 ? n(6) : 1]
}
function rect(g, x, y, w, h, r, fill, stroke, lw = 0.025) {
  g.beginPath()
  g.roundRect(x, y, w, h, r)
  if (fill) {
    g.fillStyle = fill
    g.fill()
  }
  if (stroke) {
    g.lineWidth = lw
    g.strokeStyle = stroke
    g.stroke()
  }
}
function dot(g, x, y, r, color) {
  g.beginPath()
  g.arc(x, y, r, 0, tau)
  g.fillStyle = color
  g.fill()
}
function text(g, str, x, y, size, color, weight = 650) {
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.save()
  g.translate(x, y)
  g.scale(size / 100, size / 100)
  g.fillStyle = color
  g.font = weight + ' 100px Inter, sans-serif'
  g.fillText(String(str), 0, 0)
  g.restore()
}
function leads(g, mask, col, width = 0.16) {
  g.strokeStyle = col
  g.lineWidth = width
  g.beginPath()
  for (let i = 0; i < 4; i++)
    if (mask & (1 << i)) {
      g.moveTo(0, 0)
      g.lineTo(dirs[i].x * 0.505, dirs[i].y * 0.505)
    }
  g.stroke()
}
export function value(v, vm, vertical = false) {
  const signals = vertical ? v.v : v.h
  return !!vm && !!signals?.some((k) => vm.read((v.prefix || '') + k))
}
// An arm into empty space ends in a knob short of the edge; one into a
// part's blank side is red.
function ends(g, v, col) {
  for (let i = 0; i < 4; i++) {
    const { x, y } = dirs[i]
    if (v.open & (1 << i)) {
      g.strokeStyle = col
      g.lineWidth = 0.17
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(x * 0.3, y * 0.3)
      g.stroke()
      dot(g, x * 0.3, y * 0.3, 0.11, col)
    }
    if (v.fault & (1 << i)) {
      g.strokeStyle = '#e5484d'
      g.lineWidth = 0.16
      g.beginPath()
      g.moveTo(x * 0.2, y * 0.2)
      g.lineTo(x * 0.505, y * 0.505)
      g.stroke()
    }
  }
}
function drawCell(g, v, vm, size, mini) {
  if (v.kind === 'fill') return
  const m = (v.internal || 0) | (v.mask || 0),
    high = value(v, vm),
    col = high ? blue : off
  g.save()
  g.translate(v.x, v.y)
  if (size < 5 && !v.lamp && v.kind !== 'wire') {
    g.fillStyle = high ? blue : v.kind === 'gate' ? off : '#9872cd'
    g.fillRect(-0.36, -0.36, 0.72, 0.72)
    g.restore()
    return
  }
  if (v.lamp) {
    leads(g, m, col)
    lamp(g, high, size, v.kind === 'lamp', v.tint)
  } else if (v.kind === 'wire') {
    const split = m & bridge,
      vertical = value(v, vm, true)
    if (size >= 10)
      rect(
        g,
        -0.475,
        -0.475,
        0.95,
        0.95,
        0.09,
        dark ? (high || vertical ? '#163446' : '#202b3b') : high || vertical ? '#dce8ff' : '#e8edf5',
      )
    if (split) {
      leads(g, 10, vertical ? blue : off)
      // Next to another bridge the hop stays up, so a row reads as one.
      const r = 0.23,
        run = v.run || 0
      g.beginPath()
      if (run & 4) g.moveTo(-0.505, -r)
      else {
        g.moveTo(-0.505, 0)
        g.lineTo(-r, 0)
        g.arc(0, 0, r, Math.PI, Math.PI * 1.5)
      }
      if (run & 1) g.lineTo(0.505, -r)
      else {
        g.lineTo(0, -r)
        g.arc(0, 0, r, Math.PI * 1.5, 0)
        g.lineTo(0.505, 0)
      }
      g.strokeStyle = dark ? '#10151e' : '#f8fbff'
      g.lineWidth = 0.29
      g.stroke()
      g.strokeStyle = col
      g.lineWidth = 0.145
      g.stroke()
    } else {
      leads(g, m & ~(size < 8 ? 0 : v.open || 0), col, size < 8 ? 0.45 : 0.17)
      const count = (m & 15).toString(2).split('1').length - 1
      if (count >= 3) {
        dot(g, 0, 0, 0.19, col)
        dot(g, 0, 0, 0.075, 'white')
      } else if (m !== 5 && m !== 10) dot(g, 0, 0, 0.086, col)
      else if (size > 25 && !v.open) dot(g, 0, 0, 0.055, high ? '#acc8ff' : '#e5ecfa')
    }
    if (size >= 8) ends(g, v, col)
  } else if (v.kind === 'port') {
    leads(g, m, col)
    const input = v.source,
      exposed = !v.inside || v.pin
    const color = v.inside ? '#7956c9' : high ? blue : '#7b8ba5'
    rect(g, -0.445, -0.425, 0.89, 0.89, 0.16, exposed ? color : '#9c94b9')
    rect(
      g,
      -0.445,
      -0.46,
      0.89,
      0.85,
      0.15,
      high && input && !v.inside ? blue : dark ? '#1d2a3e' : '#fff',
      color,
      0.035,
    )
    const foreground = high && input && !v.inside ? (dark ? '#102131' : 'white') : ink
    if (size >= 14 && !mini) {
      text(g, v.name, 0, -0.155, Math.min(0.34, 1.2 / v.name.length), foreground, 750)
      if (input && !v.inside) {
        rect(g, -0.25, 0.075, 0.5, 0.235, 0.117, high ? '#b9d1ff' : '#c2cee0')
        dot(g, high ? 0.13 : -0.13, 0.19, 0.09, high ? blue : 'white')
      } else {
        dot(g, 0, 0.17, 0.155, high ? blue : dark ? '#405170' : '#d8e1f0')
        text(g, +high, 0, 0.18, 0.193, high ? (dark ? '#0c1c2d' : 'white') : ink, 750)
      }
    } else rect(g, -0.26, -0.26, 0.52, 0.52, 0.04, col)
  } else {
    const gate = !!v.input
    if (gate && m && size >= 10) rect(g, -0.475, -0.475, 0.95, 0.95, 0.09, dark ? '#163446' : '#dce8ff')
    if (gate) {
      leads(g, m & (1 << v.dir), col)
      leads(g, m & (1 << ((v.dir + 2) % 4)), value(v, vm, true) ? blue : off)
    } else leads(g, m, col)
    rect(
      g,
      -0.43,
      -0.43,
      0.86,
      0.86,
      0.12,
      dark ? (v.type === 'DELAY' ? '#644d2d' : '#253754') : v.type === 'DELAY' ? '#fff2d9' : '#f2f6ff',
      high ? blue : ink,
      0.035,
    )
    g.rotate((v.dir * Math.PI) / 2)
    if (gate) {
      leads(g, 5, ink, 0.04)
      if (v.type === 'NOT') {
        g.beginPath()
        g.moveTo(-0.245, -0.26)
        g.lineTo(0.15, 0)
        g.lineTo(-0.245, 0.26)
        g.closePath()
        g.fillStyle = dark ? '#4887bf' : '#dce8ff'
        g.fill()
        g.stroke()
        dot(g, 0.22, 0, 0.094, ink)
        dot(g, 0.22, 0, 0.048, 'white')
      } else if (v.type === 'DIODE') {
        g.beginPath()
        g.moveTo(-0.2, -0.24)
        g.lineTo(0.16, 0)
        g.lineTo(-0.2, 0.24)
        g.closePath()
        g.fillStyle = dark ? '#4887bf' : '#dce8ff'
        g.fill()
        g.stroke()
        g.beginPath()
        g.moveTo(0.19, -0.24)
        g.lineTo(0.19, 0.24)
        g.lineWidth = 0.06
        g.strokeStyle = ink
        g.stroke()
      } else {
        rect(g, -0.22, -0.23, 0.44, 0.46, 0.04, dark ? '#644d2d' : '#fff7e7', ink, 0.04)
        text(g, 'D', 0, 0.015, 0.29, ink)
      }
      dot(g, 0.405, 0, 0.067, col)
      dot(g, -0.405, 0, 0.067, value(v, vm, true) ? blue : off)
    } else text(g, v.type, 0, 0.015, 0.42, col)
  }
  g.restore()
}
// Set the palette from the page theme. The key changes when sprites built
// for the other theme must be redrawn.
export function theme() {
  dark = !document.documentElement.classList.contains('light')
  blue = dark ? '#46d7ff' : '#245ffd'
  ink = dark ? '#e0ebfa' : '#203353'
  off = dark ? '#7587a0' : '#879bb8'
  return { dark, key: dark ? 'dark' : 'light' }
}
// Paint one cell at the origin with chosen signal values, for a sprite.
export function glyph(g, v, horizontal, vertical, size) {
  const cell = { ...v, x: 0, y: 0, prefix: '', h: ['h'], v: ['v'] }
  drawCell(g, cell, { read: (k) => (k === 'h' ? horizontal : vertical) }, size, false)
}
function lamp(g, high, size, probe, tint = '#60f5bb') {
  const width = 0.9
  const z = width / 2
  rect(g, -z, -z, width, width, 0.12, '#14283e', probe ? '#e5a735' : '#365670', 0.045)
  const edge = size > 20 ? 0.11 : 0.055
  if (high) {
    g.shadowColor = '#37dca5'
    g.shadowBlur = Math.min(9, size * 0.22)
  }
  rect(g, -z + edge, -z + edge, width - 2 * edge, width - 2 * edge, 0.065, high ? tint : '#38536e')
  g.shadowBlur = 0
  if (size > 22) rect(g, -0.24, -0.24, 0.48, 0.065, 0.03, high ? '#ceffeb' : '#57718a')
}
function feedback(g, path, size) {
  g.save()
  g.beginPath()
  for (const p of path) g.lineTo(p.x, p.y)
  g.closePath()
  g.lineJoin = 'round'
  g.lineWidth = Math.max(0.31, 4 / size)
  g.strokeStyle = '#fff8f5'
  g.stroke()
  g.lineWidth = Math.max(0.19, 2 / size)
  g.strokeStyle = '#e03625'
  g.stroke()
  g.lineDashOffset = -performance.now() / 350
  g.setLineDash([0.27, 1.73])
  g.strokeStyle = '#ffb394'
  g.stroke()
  g.setLineDash([])
  for (const v of path)
    if (v.kind === 'gate' || v.kind === 'port') {
      rect(g, v.x - 0.48, v.y - 0.48, 0.96, 0.96, 0.1, null, '#de3221', 0.065)
    }
  g.restore()
}
export function render(
  canvas,
  {
    board,
    vm,
    cx,
    cy,
    size,
    hover,
    hoverZone = -1,
    brush,
    preview,
    selection,
    marquee,
    guide,
    failures,
    box,
    handles = [],
    bank,
    display = false,
    areaTool = false,
    areaLamp,
    areaPreview,
    invalidArea,
    loop = [],
    mini = false,
    gpu = null,
    stamp = '',
  },
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    ratio = devicePixelRatio || 1
  if (!w || !h) return
  theme()
  // The board itself draws on the GPU. Only small previews such as chip
  // thumbnails and the minimap paint their cells here.
  if (!mini && !gpu) throw Error('The board needs the WebGL2 renderer.')
  const g = canvas.getContext('2d')
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  g.setTransform(ratio, 0, 0, ratio, 0, 0)
  g.clearRect(0, 0, w, h)
  const ox = w / 2 - cx * size,
    oy = h / 2 - cy * size
  if (display || loop.length) g.globalAlpha = loop.length ? 0.57 : 0.16
  g.translate(ox, oy)
  g.scale(size, size)
  const frameColor = (b) => ['#8462cf', '#079c96', '#d48636'][(b.depth - 1) % 3]
  function frameRect(b, fill) {
    rect(
      g,
      b.left - 0.49,
      b.top - 0.49,
      b.w - 0.02,
      b.h - 0.02,
      0.13,
      fill,
      frameColor(b),
      Math.min(0.12, 1.6 / size),
    )
  }
  // A chip's internals sit under a veil. Its terminals, its name and
  // everything outside it draw above, so the outer layer reads first.
  // Frames on screen, leaving out nested ones too small to see.
  const seen = (b) =>
    !(
      b.right + 0.5 < cx - w / (2 * size) ||
      b.left - 0.5 > cx + w / (2 * size) ||
      b.bottom + 0.5 < cy - h / (2 * size) ||
      b.top - 0.5 > cy + h / (2 * size)
    ) &&
    (b.depth === 1 || mini || Math.min(b.w, b.h) * size >= 6)
  const frames = board.frames.filter(seen)
  const chips = frames.filter((b) => b.depth === 1)
  const veilColor = dark ? '#10151ec4' : '#f5f8fcc9'
  const visible = (p) =>
    Math.abs((p.x - cx) * size) <= w / 2 + size && Math.abs((p.y - cy) * size) <= h / 2 + size
  const fade = display ? 1 : areaTool || mini ? 0 : Math.min(1, Math.max(0, (28 - size) / 16))
  // Snap shared boundaries once in device pixels so adjacent rectangles
  // tile without antialiasing seams even at fractional zoom or pixel ratio.
  const snap = (n, origin) => Math.round((origin + (n - 0.5) * size) * ratio)
  function fillArea(a, color) {
    const left = snap(a.left, ox),
      top = snap(a.top, oy)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = color
    g.fillRect(left, top, snap(a.right + 1, ox) - left, snap(a.bottom + 1, oy) - top)
    g.setTransform(size * ratio, 0, 0, size * ratio, ox * ratio, oy * ratio)
  }
  const under = (v) => v.inside && !v.pin
  function names(chips) {
    for (const b of chips) {
      const z = Math.min(0.4, (b.w - 0.3) / (b.name.length * 0.76 + 0.9), (b.h - 0.2) / 1.65)
      if (z * size < 6) continue
      const x = b.left - 0.5 + b.w / 2,
        y = b.top - 0.5 + b.h / 2,
        wide = z * (b.name.length * 0.76 + 0.9)
      rect(g, x - wide / 2, y - z * 0.825, wide, z * 1.65, 0.07, frameColor(b))
      text(g, b.name, x, y, z, 'white')
    }
  }
  function veil(chips, mini) {
    for (const b of chips) frameRect(b, veilColor)
    if (!mini) names(chips)
  }
  // Lamps whose rectangle is on screen; a lit one wins an overlap.
  const shown = board.lamps.filter((v) => {
    const a = v.area
    return !(
      a.right + 0.5 < cx - w / (2 * size) ||
      a.left - 0.5 > cx + w / (2 * size) ||
      a.bottom + 0.5 < cy - h / (2 * size) ||
      a.top - 0.5 > cy + h / (2 * size)
    )
  })
  const active = loop.length || mini ? [] : shown.filter((v) => value(v, vm))
  if (!mini) {
    const alpha = display || loop.length ? (loop.length ? 0.57 : 0.16) : 1
    const none = [0, 0, 0, 0]
    const box = (x, y, bw, bh, fill, stroke, radius, width, k = 1) => {
      const f = fill ? rgba(fill) : none
      f[3] *= k
      return [x, y, bw, bh, ...f, ...(stroke ? rgba(stroke) : none), radius, width]
    }
    const frameBox = (b, fill) =>
      box(b.left - 0.49, b.top - 0.49, b.w - 0.02, b.h - 0.02, fill, frameColor(b), 0.13, Math.min(0.12, 1.6 / size))
    const area = (a, color, k) => box(a.left - 0.5, a.top - 0.5, a.w, a.h, color, null, 0, 0, k)
    const below = frames.map((b) => frameBox(b, frameColor(b) + '09'))
    if (!loop.length) {
      for (const v of shown) if (!active.includes(v)) below.push(area(v.area, '#17345110'))
      for (const v of active) below.push(area(v.area, (v.tint || '#20d99d') + '48'))
    }
    const above = []
    if (!loop.length && fade) {
      for (const v of shown) above.push(area(v.area, '#203952', fade))
      for (const v of active) above.push(area(v.area, v.tint || '#60f5bb', fade))
    }
    gpu.draw({
      board,
      vm,
      stamp,
      cx,
      cy,
      size,
      alpha,
      gridAlpha: alpha,
      rectangles: { below, veils: chips.map((b) => frameBox(b, veilColor)), above },
    })
    g.globalAlpha = 1
    names(chips)
    if (loop.length) feedback(g, loop, size)
  } else {
    // Thumbnails: frames, internals under the veil, then the outer layer.
    for (const b of board.frames) frameRect(b, frameColor(b) + '09')
    const all = [...board.cells.all()]
    for (const v of all) if (under(v) && visible(v)) drawCell(g, v, vm, size, mini)
    veil(chips, mini)
    for (const v of all) if (!under(v) && visible(v)) drawCell(g, v, vm, size, mini)
  }
  function outline(a, color, width) {
    g.strokeStyle = color
    g.lineWidth = width / size
    g.strokeRect(a.left - 0.5, a.top - 0.5, a.w, a.h)
  }
  if (areaTool) {
    for (const v of board.lamps) if (!v.inside) outline(v.area, '#245efa77', 1.5)
    const target = areaLamp || (hover && board.cells.get(key(hover)))
    if (target?.lamp) {
      const a = areaPreview || target.area
      const color = invalidArea ? '#ce3728' : blue
      fillArea(a, color + '2b')
      outline(a, color, 2.5)
      g.setLineDash([5 / size, 4 / size])
      g.beginPath()
      g.moveTo(target.x, target.y)
      g.lineTo((a.left + a.right) / 2, (a.top + a.bottom) / 2)
      g.stroke()
      g.setLineDash([])
      rect(g, target.x - 0.48, target.y - 0.48, 0.96, 0.96, 0.1, null, color, 3 / size)
    }
  }
  if (failures)
    for (const k of failures) {
      const p = unpack(k)
      rect(g, p.x - 0.54, p.y - 0.54, 1.08, 1.08, 0.13, '#fa574624', '#ff6e61', 3 / size)
    }
  if (bank)
    for (const p of bank)
      rect(g, p.x - 0.48, p.y - 0.48, 0.96, 0.96, 0.07, '#22e1b828', '#36e3bf', 2 / size)
  if (box) outline(box, '#539fff', 1.5)
  for (const [i, p] of handles.entries()) {
    const add = i === handles.length - 1
    const r = (add ? 9 : 5) / size
    rect(g, p.x - r, p.y - r, 2 * r, 2 * r, 2 / size, add ? '#3278ee' : 'white', '#4688ff', 1 / size)
    if (add) text(g, '+', p.x, p.y, 15 / size, 'white')
  }
  if (hover && !preview && !mini) {
    const v = board.cells.get(key(hover))
    // Outputs show a solid dot and inputs a ring.
    if (v && v.kind !== 'wire' && size >= 20)
      dirs.forEach((a, i) => {
        const way = side(v, i)
        if (!way) return
        const r = i === hoverZone ? 1.8 : 1
        dot(g, v.x + a.x * 0.46, v.y + a.y * 0.46, (3.6 * r) / size, '#298aff')
        if (way === 'in') dot(g, v.x + a.x * 0.46, v.y + a.y * 0.46, (1.8 * r) / size, 'white')
      })
    else if (v && hoverZone >= 0 && size >= 20) {
      const a = dirs[hoverZone]
      dot(g, v.x + a.x * 0.46, v.y + a.y * 0.46, 5 / size, '#298aff')
      dot(g, v.x + a.x * 0.46, v.y + a.y * 0.46, 2.5 / size, 'white')
    }
  }
  if (guide && !display && !fade) {
    g.setLineDash([0.12, 0.11])
    g.strokeStyle = '#85a8ff'
    g.lineWidth = 0.045
    g.beginPath()
    g.moveTo(0, 1.5)
    g.lineTo(0, -1.75)
    g.stroke()
    g.setLineDash([])
    dot(g, 0, -2, 0.24, '#275eff35')
    dot(g, 0, -2, 0.15, blue)
    dot(g, 0, -2, 0.09, 'white')
  }
  const tint = (p, color) =>
    rect(g, p.x - 0.47, p.y - 0.47, 0.94, 0.94, 0.07, color + '27', color, 0.035)
  if (selection) {
    // A selected chip is lit as one rectangle.
    const lit = new Set()
    for (const k of selection) {
      const owner = board.cells.get(k)?.owner,
        R = owner && board.source?.parts.get(owner)?.region
      if (R) {
        if (lit.has(R)) continue
        lit.add(R)
        const b = R.box
        if (seen({ ...b, depth: 1 })) rect(g, b.left - 0.48, b.top - 0.48, b.w - 0.04, b.h - 0.04, 0.05, '#4985ff25')
        continue
      }
      const p = unpack(k)
      if (visible(p)) rect(g, p.x - 0.48, p.y - 0.48, 0.96, 0.96, 0.05, '#4985ff25')
    }
  }
  if (marquee)
    rect(
      g,
      marquee.left - 0.5,
      marquee.top - 0.5,
      marquee.w,
      marquee.h,
      0,
      '#245eff14',
      blue,
      1.5 / size,
    )
  if (preview) {
    // A ghost chip is layered like a placed one: internals, veil, then face.
    // A refused stroke reads as usual, with only the tiles at fault in red.
    const color = preview.error && !preview.conflicts ? '#e34242' : '#2663ff'
    const frames = preview.ghost ? (preview.frames || []).filter(seen) : []
    // A whole chip carried along is drawn from its own tiles, only where
    // the screen shows them, or as one picture when zoomed out.
    for (const chip of preview.chips || []) {
      const b = chip.box
      if (!seen({ ...b, depth: 1 })) continue
      if (size < 10) {
        g.imageSmoothingEnabled = false
        g.drawImage(chipPicture(chip.e, theme().key).canvas, b.left - 0.5, b.top - 0.5, b.w, b.h)
        continue
      }
      const left = Math.max(b.left, Math.floor(cx - w / (2 * size)) - 1),
        right = Math.min(b.right, Math.ceil(cx + w / (2 * size)) + 1),
        top = Math.max(b.top, Math.floor(cy - h / (2 * size)) - 1),
        bottom = Math.min(b.bottom, Math.ceil(cy + h / (2 * size)) + 1)
      for (let x = left; x <= right; x++)
        for (let y = top; y <= bottom; y++) {
          const t = chipTile(chip.e, x - chip.x, y - chip.y)
          if (t && t.kind !== 'fill') drawCell(g, { ...t, x, y }, null, size, false)
        }
    }
    if (frames.length) {
      for (const p of preview.cells) if (p && under(p) && visible(p)) drawCell(g, p, null, size, false)
      for (const b of frames) frameRect(b, color + '09')
      veil(frames.filter((b) => b.depth === 1), false)
    }
    for (const p of preview.cells) {
      if (!p || (frames.length && under(p))) continue
      if (preview.ghost && p.lamp && p.area) outline(p.area, preview.error ? '#e34242' : blue, 1.5)
      if (preview.ghost && visible(p)) drawCell(g, p, null, size, false)
      tint(p, color)
    }
    if (preview.error) for (const b of frames) if (b.depth === 1) frameRect(b, color + '18')
    for (const c of preview.conflicts || []) rect(g, c.x - 0.47, c.y - 0.47, 0.94, 0.94, 0.1, '#e3424233', '#e34242', 0.09)
    // An erase draws its lanes, and the arms it takes off, as red lines.
    if (preview.cuts?.length || preview.lines?.length) {
      g.save()
      g.strokeStyle = '#e34242'
      g.lineWidth = 0.14
      g.lineCap = 'round'
      g.beginPath()
      for (const [a, b] of preview.lines || []) {
        g.moveTo(a.x, a.y)
        g.lineTo(b.x, b.y)
      }
      g.stroke()
      for (const c of preview.cuts || []) {
        if (!c.arms) continue
        g.beginPath()
        for (let i = 0; i < 4; i++)
          if (c.arms & (1 << i)) {
            g.moveTo(c.x, c.y)
            g.lineTo(c.x + dirs[i].x * 0.47, c.y + dirs[i].y * 0.47)
          }
        g.stroke()
      }
      g.restore()
    }
  } else if (brush) {
    for (const p of brush) tint(p, blue)
    if (brush.ghost && visible(brush.ghost)) drawCell(g, brush.ghost, null, size, false)
    if (brush.length > 1) {
      const a = brush[0],
        b = brush.at(-1)
      if (a.x === b.x || a.y === b.y) {
        // A straight brush: a tick across each lane, in one frame.
        const vertical = a.x === b.x
        for (const p of brush)
          rect(
            g,
            p.x - (vertical ? 0.19 : 0.035),
            p.y - (vertical ? 0.035 : 0.19),
            vertical ? 0.38 : 0.07,
            vertical ? 0.07 : 0.38,
            0.035,
            blue,
          )
        rect(g, Math.min(a.x, b.x) - 0.49, Math.min(a.y, b.y) - 0.49, Math.abs(b.x - a.x) + 0.98, Math.abs(b.y - a.y) + 0.98, 0.08, null, blue, 0.045)
      } else {
        // A diagonal: each tile framed, on a line along the brush.
        for (const p of brush) rect(g, p.x - 0.45, p.y - 0.45, 0.9, 0.9, 0.08, null, blue, 0.045)
        g.beginPath()
        g.moveTo(a.x, a.y)
        g.lineTo(b.x, b.y)
        g.strokeStyle = blue
        g.lineWidth = 0.05
        g.stroke()
      }
    }
    // A tile on a wire starts its lane from that wire.
    for (const p of brush.joins || []) dot(g, p.x, p.y, 0.13, blue)
  } else if (hover) tint(hover, blue)
}
// The minimap shows each tile as one pixel. A chunk of tiles is painted once
// and kept with the chunk, which later layouts share until they change it.
const chunkPictures = new WeakMap()
const minimapColor = (v) =>
    v.kind === 'fill'
      ? [132, 98, 207, 60]
      : v.inside && !v.pin
        ? [...rgba(off).slice(0, 3).map((n) => n * 255), 90]
        : v.lamp
          ? [55, 220, 165, 255]
          : v.kind === 'wire'
            ? [...rgba(off).slice(0, 3).map((n) => n * 255), 255]
            : v.kind === 'gate'
              ? [...rgba(ink).slice(0, 3).map((n) => n * 255), 255]
              : [152, 114, 205, 255]
function chunkPicture(c, key) {
  const kept = chunkPictures.get(c)
  if (kept?.key === key) return kept
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const g = canvas.getContext('2d'),
    img = g.createImageData(32, 32)
  const color = minimapColor
  let x0 = 0,
    y0 = 0
  c.cells?.forEach((v, i) => {
    if (!v) return
    x0 = v.x - (v.x & 31)
    y0 = v.y - (v.y & 31)
    img.data.set(color(v), ((i & 31) * 32 + (i >> 5)) * 4)
  })
  g.putImageData(img, 0, 0)
  const picture = { key, canvas, x: x0, y: y0 }
  chunkPictures.set(c, picture)
  return picture
}
// A chip's insides, painted once for each chip and turn.
export function chipPicture(e, key) {
  const kept = chunkPictures.get(e)
  if (kept?.key === key) return kept
  const b = e.box,
    canvas = document.createElement('canvas')
  canvas.width = b.w
  canvas.height = b.h
  const g = canvas.getContext('2d'),
    img = g.createImageData(b.w, b.h)
  // Drawn like tiles outside a chip; the veil over it dims it already.
  for (const v of e.list)
    if (v.kind !== 'fill')
      img.data.set(minimapColor({ ...v, inside: false }), ((v.y - b.top) * b.w + (v.x - b.left)) * 4)
  g.putImageData(img, 0, 0)
  const picture = { key, canvas }
  chunkPictures.set(e, picture)
  return picture
}
// Draw a whole board as a minimap, with the tile at (cx, cy) in the middle
// and z pixels per tile.
export function overview(canvas, board, cx, cy, z) {
  const ratio = devicePixelRatio || 1,
    w = canvas.clientWidth,
    h = canvas.clientHeight
  canvas.width = Math.round(w * ratio)
  canvas.height = Math.round(h * ratio)
  const g = canvas.getContext('2d')
  const key = theme().key
  g.setTransform(z * ratio, 0, 0, z * ratio, ratio * (w / 2 - (cx + 0.5) * z), ratio * (h / 2 - (cy + 0.5) * z))
  g.imageSmoothingEnabled = z < 1
  for (const c of board.cells.chunks.values()) {
    if (!c.n) continue
    const p = chunkPicture(c, key)
    g.drawImage(p.canvas, p.x, p.y)
  }
  for (const R of board.cells.regions()) g.drawImage(chipPicture(R.e, key).canvas, R.box.left, R.box.top)
  g.lineWidth = 1.5 / z
  for (const b of board.frames)
    if (b.depth === 1) {
      g.strokeStyle = '#8462cf'
      g.strokeRect(b.left, b.top, b.w, b.h)
    }
}
