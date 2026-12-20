// A panel stores only output names. Every lamp reads a single wire.
export function panelFor(spec, w, h) {
  const cells = Array(w * h).fill(null)
  // Outputs fill each group of lamps, such as one character, in reading
  // order, and the groups follow in reading order too.
  const own = spec.panel?.[0] === w && spec.panel?.[1] === h,
    gw = (own && spec.groupWidth) || w,
    gh = (own && spec.groupHeight) || h,
    across = w / gw
  spec.outs.forEach((name, i) => {
    const g = Math.floor(i / (gw * gh)),
      j = i % (gw * gh)
    const pos = ((Math.floor(g / across) * gh + Math.floor(j / gw)) * w) + (g % across) * gw + (j % gw)
    if (i < cells.length) cells[pos] = name
  })
  return { w, h, cells }
}
export function panelsFor(s, d, lib) {
  const panels = []
  if (d.panel) panels.push({ name: s.name, panel: d.panel, path: '' })
  // Include panels inside saved components, preserving instance identity.
  const stack = d.nodes.map((n) => [n, n.id + '.'])
  while (stack.length) {
    const [node, path] = stack.pop(),
      c = lib[node.type]
    if (!c?.design) continue
    if (c.design.panel) panels.push({ name: c.name, panel: c.design.panel, path })
    for (const sub of c.design.nodes) if (lib[sub.type]) stack.push([sub, path + sub.id + '.'])
  }
  return panels
}

// Map the physical lamps to the target bitmap once per verification.
// The saved chip continues to expose its actual pin order to other designs.
export function lampMap(spec, panel) {
  const [w, h] = spec.panel
  if (!panel || panel.w !== w || panel.h !== h)
    throw Error('Build a ' + w + ' × ' + h + ' light panel on the grid first.')
  const order = panelFor(spec, w, h)
  return order.cells.map((name, i) => ({
    expected: spec.outs.indexOf(name),
    actual: spec.outs.indexOf(panel.cells[i]),
    row: 1 + Math.floor(i / w),
    col: 1 + (i % w),
  }))
}

// Geometry, not the order in which lamps were placed, defines the bitmap.
// Columns can be farther apart between digits than within a single digit.
export function orderedLamps(spec, points) {
  const [w, h] = spec.panel
  if (points.length !== w * h || points.some((p) => !p))
    throw Error('Use exactly ' + w * h + ' lamps in a ' + w + ' × ' + h + ' grid.')
  const sorted = points.slice().sort((a, b) => a.y - b.y || a.x - b.x)
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i],
      col = i % w
    if (
      p.x !== sorted[col].x ||
      p.y !== sorted[i - col].y ||
      (col && p.x - sorted[i - 1].x < 1) ||
      (i >= w && p.y - sorted[i - w].y < 1)
    )
      throw Error(
        'Align the lamps in ' +
          h +
          ' row' +
          (h === 1 ? '' : 's') +
          ' and ' +
          w +
          ' column' +
          (w === 1 ? '' : 's') +
          '.',
      )
  }
  return sorted
}
export function physicalPanel(s, d) {
  if (!d.lampGrid) return d.panel
  const order = panelFor(s, ...s.panel)
  if (d.lampGrid === 'nested') {
    if (d.lampError) throw Error(d.lampError)
    return order
  }
  order.cells = orderedLamps(
    s,
    s.outs.map((name) => d.ports[name] && { ...d.ports[name], name }),
  ).map((p) => p.name)
  return order
}
export function pixelZone(pitch) {
  const start = -Math.floor(pitch / 2),
    end = start + pitch - 1
  return { left: start, top: start, right: end, bottom: end, auto: true }
}
export function arrangeLamps(s, d, x = 3, y = 0, pitch = 3) {
  const [w, h] = s.panel
  const next = { ...d, ports: { ...d.ports }, lampGrid: true, lampPitch: pitch }
  delete next.panel
  delete next.lampError
  panelFor(s, w, h).cells.forEach((name, i) => {
    const z = d.ports[name]?.zone
    next.ports[name] = {
      tint: d.ports[name]?.tint,
      zone: z && !z.auto ? z : pixelZone(pitch),
      x: x + (i % w) * pitch,
      y: y + Math.floor(i / w) * pitch - Math.floor(((h - 1) * pitch) / 2),
    }
  })
  return next
}

export function lampLabel(w, h, index) {
  if (w === 3 && h === 1) return ['Left', 'Middle', 'Right'][index]
  if (h === 1 || w === 1) return 'Lamp ' + (index + 1)
  return 'R' + (Math.floor(index / w) + 1) + ' C' + ((index % w) + 1)
}
