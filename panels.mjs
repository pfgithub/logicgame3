// A panel stores only output names. Every lamp reads a single wire.
export function panelFor(spec, w, h) {
  const cells = Array(w * h).fill(null)
  spec.outs.forEach((name, i) => {
    const group = spec.groupWidth && spec.panel[0] === w && spec.panel[1] === h ? spec.groupWidth : w
    const block = group * h
    const pos = Math.floor(i / block) * group + Math.floor((i % block) / group) * w + (i % group)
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
    throw Error('Build a ' + w + ' × ' + h + ' light panel in the sidebar first.')
  const order = panelFor(spec, w, h)
  return order.cells.map((name, i) => ({
    expected: spec.outs.indexOf(name),
    actual: spec.outs.indexOf(panel.cells[i]),
    row: 1 + Math.floor(i / w),
    col: 1 + (i % w),
  }))
}
