import { dirs, bridge, key, unpack } from './grid.mjs'
const blue = '#245ffd',
  ink = '#203353',
  off = '#879bb8'
const tau = Math.PI * 2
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
function drawCell(g, v, vm, size, mini) {
  const m = (v.internal || 0) | (v.mask || 0),
    high = value(v, vm),
    col = high ? blue : off
  g.save()
  g.translate(v.x, v.y)
  if (v.lamp) {
    leads(g, m, col)
    lamp(g, high, size, v.kind === 'lamp', false)
  } else if (v.kind === 'wire') {
    const split = m & bridge,
      vertical = value(v, vm, true)
    if (size >= 10) rect(g, -0.475, -0.475, 0.95, 0.95, 0.09, high || vertical ? '#dce8ff' : '#e8edf5')
    if (split) {
      leads(g, 10, vertical ? blue : off)
      g.beginPath()
      g.moveTo(-0.505, 0)
      g.lineTo(-0.23, 0)
      g.arc(0, 0, 0.23, Math.PI, 0)
      g.lineTo(0.505, 0)
      g.strokeStyle = '#f8fbff'
      g.lineWidth = 0.29
      g.stroke()
      g.strokeStyle = col
      g.lineWidth = 0.145
      g.stroke()
    } else {
      leads(g, m, col, size < 8 ? 0.45 : 0.17)
      const count = (m & 15).toString(2).split('1').length - 1
      if (count >= 3) {
        dot(g, 0, 0, 0.19, col)
        dot(g, 0, 0, 0.075, 'white')
      } else if (count === 1) dot(g, 0, 0, 0.13, col)
      else if (m !== 5 && m !== 10) dot(g, 0, 0, 0.086, col)
      else if (size > 25) dot(g, 0, 0, 0.055, high ? '#acc8ff' : '#e5ecfa')
    }
  } else if (v.kind === 'port') {
    leads(g, m, col)
    const input = v.source,
      exposed = !v.inside || v.pin
    const color = v.inside ? '#7956c9' : high ? blue : '#7b8ba5'
    rect(g, -0.445, -0.425, 0.89, 0.89, 0.16, exposed ? color : '#9c94b9')
    rect(g, -0.445, -0.46, 0.89, 0.85, 0.15, high && input && !v.inside ? blue : '#fff', color, 0.035)
    const foreground = high && input && !v.inside ? 'white' : ink
    if (size >= 14 && !mini) {
      text(g, v.name, 0, -0.155, Math.min(0.34, 1.2 / v.name.length), foreground, 750)
      if (input && !v.inside) {
        rect(g, -0.25, 0.075, 0.5, 0.235, 0.117, high ? '#b9d1ff' : '#c2cee0')
        dot(g, high ? 0.13 : -0.13, 0.19, 0.09, high ? blue : 'white')
      } else {
        dot(g, 0, 0.17, 0.155, high ? blue : '#d8e1f0')
        text(g, +high, 0, 0.18, 0.193, high ? 'white' : ink, 750)
      }
    } else rect(g, -0.26, -0.26, 0.52, 0.52, 0.04, col)
  } else {
    const gate = !!v.input
    if (gate && m && size >= 10) rect(g, -0.475, -0.475, 0.95, 0.95, 0.09, '#dce8ff')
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
      v.type === 'DELAY' ? '#fff2d9' : '#f2f6ff',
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
        g.fillStyle = '#dce8ff'
        g.fill()
        g.stroke()
        dot(g, 0.22, 0, 0.094, ink)
        dot(g, 0.22, 0, 0.048, 'white')
      } else {
        rect(g, -0.22, -0.23, 0.44, 0.46, 0.04, '#fff7e7', ink, 0.04)
        text(g, 'D', 0, 0.015, 0.29, ink)
      }
      dot(g, 0.405, 0, 0.067, col)
      dot(g, -0.405, 0, 0.067, value(v, vm, true) ? blue : off)
    } else text(g, v.type, 0, 0.015, 0.42, col)
  }
  g.restore()
}
function lamp(g, high, size, probe, display) {
  const width = display ? 1.54 : Math.min(1.42, Math.max(0.9, 14 / size))
  const z = width / 2
  rect(g, -z, -z, width, width, 0.12, '#14283e', probe ? '#e5a735' : '#365670', 0.045)
  const edge = size > 20 && !display ? 0.11 : 0.055
  if (high) {
    g.shadowColor = '#37dca5'
    g.shadowBlur = Math.min(9, size * 0.22)
  }
  rect(g, -z + edge, -z + edge, width - 2 * edge, width - 2 * edge, 0.065, high ? '#60f5bb' : '#38536e')
  g.shadowBlur = 0
  if (size > 22 && !display) rect(g, -0.24, -0.24, 0.48, 0.065, 0.03, high ? '#ceffeb' : '#57718a')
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
    brush,
    preview,
    selection,
    marquee,
    guide,
    display = false,
    loop = [],
    mini = false,
  },
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    ratio = devicePixelRatio || 1
  if (!w || !h) return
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
  if (!mini) {
    let stride = 1
    while (size * stride < 7) stride *= 4
    for (let axis = 0; axis < 2; axis++) {
      const origin = (axis ? oy : ox) - size / 2,
        limit = axis ? h : w
      for (
        let i = Math.floor(-origin / size / stride) * stride;
        origin + i * size <= limit;
        i += stride
      ) {
        const x = Math.round((origin + i * size) * ratio) / ratio
        g.fillStyle = i % (stride * 8) ? '#e1e7f0' : '#c5d1e2'
        if (axis) g.fillRect(0, x, w, 1)
        else g.fillRect(x, 0, 1, h)
      }
    }
  }
  g.translate(ox, oy)
  g.scale(size, size)
  for (const b of board.frames) {
    const c = ['#8462cf', '#079c96', '#d48636'][(b.depth - 1) % 3]
    rect(
      g,
      b.left - 0.49,
      b.top - 0.49,
      b.w - 0.02,
      b.h - 0.02,
      0.13,
      c + '09',
      c,
      Math.min(0.12, 1.6 / size),
    )
    if (!mini && b.w * size > 40 && b.depth < 4) {
      const z = Math.min(12 / size, 0.43, b.w / (b.name.length + 2))
      const x = b.left - 0.47,
        y = b.top - 0.48
      rect(g, x, y - z * 1.65, z * (b.name.length * 0.76 + 0.9), z * 1.65, 0.07, c)
      text(g, b.name, x + z * (b.name.length * 0.38 + 0.45), y - z * 0.78, z, 'white')
    }
  }
  const visible = (p) =>
    Math.abs((p.x - cx) * size) <= w / 2 + size && Math.abs((p.y - cy) * size) <= h / 2 + size
  for (const v of board.cells.values()) if (visible(v)) drawCell(g, v, vm, size, mini)
  g.globalAlpha = 1
  if (loop.length) feedback(g, loop, size)
  else if (display || size < 16)
    for (const v of board.lamps)
      if (visible(v)) {
        g.save()
        g.translate(v.x, v.y)
        lamp(g, value(v, vm), size, v.kind === 'lamp', display)
        g.restore()
      }
  if (guide) {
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
  if (selection) for (const k of selection) tint(unpack(k), blue)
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
    for (const p of preview.cells) {
      if (preview.ghost && !preview.error && visible(p)) drawCell(g, p, null, size, false)
      tint(p, preview.error ? '#e34242' : '#2663ff')
    }
  } else if (brush) {
    for (const p of brush) tint(p, blue)
    if (brush.length > 1) {
      const a = brush[0],
        b = brush.at(-1)
      const vertical = a.x === b.x
      for (const p of brush) {
        const x = p.x,
          y = p.y
        rect(
          g,
          x - (vertical ? 0.19 : 0.035),
          y - (vertical ? 0.035 : 0.19),
          vertical ? 0.38 : 0.07,
          vertical ? 0.07 : 0.38,
          0.035,
          blue,
        )
      }
      rect(g, a.x - 0.49, a.y - 0.49, b.x - a.x + 0.98, b.y - a.y + 0.98, 0.08, null, blue, 0.045)
    }
  } else if (hover) tint(hover, blue)
}
