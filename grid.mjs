import { primitives } from './engine.mjs'

export const point = (x, y) => ({ x, y })
export const same = (a, b) => a.x === b.x && a.y === b.y
export const coord = (p) => (typeof p === 'string' ? p : p.x + ',' + p.y)
export const snap = (p) => point(Math.round(p.x), Math.round(p.y))
const rotate = (p, r) => [p, point(-p.y, p.x), point(-p.x, -p.y), point(p.y, -p.x)][r || 0]
export const at = (p, pins) => (typeof p === 'string' ? pins[p] : p)
export const trace = (a, b, bends = []) => ({ a, b, bends })
export function initial(s, starter = false) {
  const ports = {}
  for (const list of [s.ins, s.outs])
    list.forEach((k, i) => {
      ports[k] = point(list === s.ins ? -8 : 8, i * 2 - list.length + 1)
    })
  if (s.name === 'TEXT') {
    s.outs.forEach(
      (k, i) => (ports[k] = point(6 + 14 * (i >> 4), 2 * (i % 8) - 7 + ((i >> 3) % 2 ? 10 : -10))),
    )
    s.ins.forEach((k, i) => (ports[k] = point(-19, i * 2 - 4)))
  }
  if (['ALU', 'ADD4'].includes(s.name)) {
    for (let i = 0; i < 4; i++) {
      ports['A' + i] = point(-10, i * 2 - 8)
      ports['B' + i] = point(-10, i * 2 + 2)
    }
    if (s.name === 'ALU') {
      ports.Op0 = point(-1, 10)
      ports.Op1 = point(-1, 12)
    }
  }
  const d = { ports, nodes: [], traces: [], wires: {} }
  if (starter) {
    Object.assign(ports, { A: point(-8, -3), B: point(0, 4), Y: point(8, -3) })
    d.traces.push(trace('A', 'Y'))
  }
  return d
}
export function shape(n, lib) {
  const c = lib[n.type]
  if (c) return c.shape
  if (n.type === '1' || n.type === '0') return { w: 2, h: 2, ports: { Y: point(1, 0) } }
  const gate = primitives[n.type]
  return { w: 4, h: 2, ports: { [gate.ins[0]]: point(-2, 0), [gate.outs[0]]: point(2, 0) } }
}
export function pinMap(s, d, lib) {
  const pins = {}
  for (const [k, p] of Object.entries(d.ports))
    pins[k] = { ...p, source: s.ins.includes(k), owner: '', name: k }
  for (const n of d.nodes) {
    const c = lib[n.type] || primitives[n.type]
    for (const [name, p] of Object.entries(shape(n, lib).ports)) {
      const v = rotate(p, n.r)
      pins[n.id + '.' + name] = {
        x: n.x + v.x,
        y: n.y + v.y,
        source: !c?.ins.includes(name),
        owner: n.id,
        name,
      }
    }
  }
  return pins
}
export function box(n, lib) {
  const { w, h } = shape(n, lib)
  const [a, b] = n.r % 2 ? [h, w] : [w, h]
  return { left: n.x - a / 2, right: n.x + a / 2, top: n.y - b / 2, bottom: n.y + b / 2 }
}
export function footprint(s, d, lib) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  const include = (x, y) => {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  for (const [name, p] of Object.entries(d.ports)) {
    const a = s.ins.includes(name) ? -4 : 4
    include(p.x, p.y - 1)
    include(p.x + a, p.y + 1)
  }
  for (const n of d.nodes) {
    const b = box(n, lib)
    include(b.left, b.top)
    include(b.right, b.bottom)
  }
  for (const t of d.traces)
    for (const p of [t.a, ...t.bends, t.b]) if (typeof p !== 'string') include(p.x, p.y)
  const x = Math.floor((left + right) / 2),
    y = Math.floor((top + bottom) / 2)
  const ports = Object.fromEntries(Object.entries(d.ports).map(([k, p]) => [k, point(p.x - x, p.y - y)]))
  return { x, y, w: 2 * Math.max(right - x, x - left), h: 2 * Math.max(bottom - y, y - top), ports }
}
// Keep the player's turns, with an orthogonal lead when an attached part moves.
export function path(t, pins) {
  const pts = [at(t.a, pins)]
  for (const p of [...t.bends, at(t.b, pins)]) {
    const last = pts.at(-1)
    if (same(last, p)) continue
    if (last.x !== p.x && last.y !== p.y) pts.push(point(p.x, last.y))
    pts.push(p)
  }
  return pts
}
const between = (x, a, b) => x >= Math.min(a, b) && x <= Math.max(a, b)
export function hit(pts, p) {
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1],
      b = pts[i]
    if (between(p.x, a.x, b.x) && between(p.y, a.y, b.y)) return i
  }
  return 0
}
// Only endpoints make electrical connections. Crossing a wire mid-stroke is safe.
function attach(d, pins, key) {
  const p = at(key, pins)
  for (let i = d.traces.length - 1; i >= 0; i--) {
    const t = d.traces[i],
      pts = path(t, pins),
      j = hit(pts, p)
    if (!j) continue
    if (same(pts[0], p) || same(pts.at(-1), p)) {
      const end = same(pts[0], p) ? t.a : t.b
      if (typeof key !== 'string') return end
      if (coord(key) !== coord(end)) d.traces.push(trace(key, end))
      return key
    }
    d.traces.splice(i, 1, trace(t.a, key, pts.slice(1, j)), trace(key, t.b, pts.slice(j, -1)))
    break
  }
  return key
}
export function paint(d, pins, strokes) {
  // Resolve all ends against existing copper before adding the new parallel lanes.
  const wires = strokes.map((t) => trace(attach(d, pins, t.a), attach(d, pins, t.b), t.bends))
  for (const t of wires) if (coord(t.a) !== coord(t.b)) d.traces.push(t)
}
export function network(d, pins) {
  const parents = new Map(),
    degree = new Map(),
    sources = new Map()
  function find(x) {
    let root = x
    while (parents.has(root)) root = parents.get(root)
    if (root !== x) parents.set(x, root)
    return root
  }
  for (const t of d.traces) {
    const a = coord(t.a),
      b = coord(t.b),
      u = find(a),
      v = find(b)
    if (u !== v) parents.set(v, u)
    for (const k of [a, b]) degree.set(k, (degree.get(k) || 0) + 1)
  }
  for (const [k, p] of Object.entries(pins)) {
    if (!p.source) continue
    const root = find(k)
    if (!sources.has(root)) sources.set(root, [])
    sources.get(root).push(k)
  }
  const drivers = (k) => sources.get(find(coord(k))) || []
  d.wires = {}
  for (const [k, p] of Object.entries(pins)) {
    if (p.source) continue
    const list = drivers(k)
    if (list.length) d.wires[k] = list.length === 1 ? list[0] : list
  }
  return { drivers, degree }
}
// Match a row or column from the first pin, respecting irregular saved pin spacing.
function bank(start, pins, count, vertical) {
  if (typeof start !== 'string') return []
  const first = pins[start],
    axis = vertical ? 'y' : 'x',
    fixed = vertical ? 'x' : 'y'
  const aligned = Object.keys(pins)
    .filter((k) => {
      const p = pins[k]
      return p.source === first.source && p[fixed] === first[fixed]
    })
    .sort((a, b) => pins[a][axis] - pins[b][axis])
  const own = aligned.filter((k) => pins[k].owner === first.owner)
  // An array of individual gates can form a bank too.
  const keys =
    own.length === 1 && first.owner
      ? aligned.filter((k) => pins[k].owner && pins[k].name === first.name)
      : own
  const i = keys.indexOf(start)
  const forward = keys.slice(i, i + count),
    back = keys
      .slice(0, i + 1)
      .reverse()
      .slice(0, count)
  return forward.length >= back.length ? forward : back
}
export function bundle(a, b, pins, count, bends = []) {
  if (count === 1) return [trace(a, b, bends)]
  const p = at(a, pins),
    q = at(b, pins)
  const vertical = Math.abs(q.x - p.x) >= Math.abs(q.y - p.y)
  function ends(k) {
    const main = bank(k, pins, count, vertical),
      other = bank(k, pins, count, !vertical)
    const row = main.length >= other.length ? main : other
    const dir = row.length >= 2 ? pins[row[1]].x === pins[row[0]].x : vertical
    const start = at(k, pins)
    return Array.from({ length: count }, (_, i) => {
      if (!i) return k
      if (row[i]) return row[i]
      return point(start.x + (dir ? 0 : 2 * i), start.y + (dir ? 2 * i : 0))
    })
  }
  const left = ends(a),
    right = ends(b)
  return left.map((k, i) => {
    const v = at(k, pins),
      w = at(right[i], pins)
    const shift = i - Math.floor(count / 2)
    const x = Math.round((v.x + w.x) / 2) + shift,
      y = Math.round((v.y + w.y) / 2) + shift
    const turns = vertical ? [point(x, v.y), point(x, w.y)] : [point(v.x, y), point(w.x, y)]
    return trace(k, right[i], v.x === w.x || v.y === w.y ? [] : turns)
  })
}
