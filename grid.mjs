import { pixelZone, arrangeLamps, orderedLamps, panelFor } from './panels.mjs'
import { primitives } from './engine.mjs'
import { Tiles, changes } from './tiles.mjs'
export { Tiles }
export const point = (x, y) => ({ x, y })
export const key = (p) => p.x + ',' + p.y
export const unpack = (k) => {
  const [x, y] = k.split(',').map(Number)
  return point(x, y)
}
export const equal = (a, b) => a.x === b.x && a.y === b.y
export const dirs = [point(1, 0), point(0, 1), point(-1, 0), point(0, -1)]
export const step = (p, i) => point(p.x + dirs[i].x, p.y + dirs[i].y)
export const bridge = 16
export const empty = () => ({ ports: {}, nodes: [], tiles: new Tiles(), wires: {} })
// A design copied deeply enough to change, sharing its tiles until written.
export function copyDesign(d) {
  const { tiles, ...rest } = d
  return { ...structuredClone(rest), tiles: tiles.copy() }
}
// A design as saved, with its tiles made usable again.
export const revive = (d) => d && { ...d, tiles: Tiles.of(d.tiles) }
export function initial(s, starter = false) {
  const d = empty()
  for (const list of [s.ins, s.outs])
    list.forEach((k, i) => {
      d.ports[k] = point(list === s.ins ? -5 : 5, i - Math.floor(list.length / 2))
    })
  if (s.name === 'FULL' || s.name === 'SLICE4') {
    const h = s.name === 'FULL' ? 5 : 12
    d.ports.Cin = point(0, -h)
    d.ports.Cout = point(0, h)
    if (h === 5) Object.assign(d.ports, { A: point(-5, -2), B: point(-5, 2), Sum: point(5, 0) })
  }
  if (s.name === 'TEXT')
    s.outs.forEach(
      (k, i) => (d.ports[k] = point(3 + 8 * (i >> 4), (i % 8) - 4 + ((i >> 3) % 2 ? 5 : -5))),
    )
  if (s.panel) return arrangeLamps(s, d)
  // A opposite Z and B opposite Y, so the only crossing is the one-way one.
  if (s.name === 'TAP') d.ports = { A: point(-4, -2), Z: point(4, -2), B: point(-4, 2), Y: point(4, 2) }
  if (starter) {
    d.ports = { A: point(-5, -2), Y: point(5, -2), B: point(0, 2) }
    // A bus from A to Y, its ends going into them.
    for (let x = -4; x <= 4; x++) d.tiles.setAt(x, -2, 5)
  }
  return d
}
// Cell edges use bits E S W N. A bridge splits one four-way cell into two nets.
export function transform(p, t) {
  let x = t.flip ? -p.x : p.x,
    y = p.y
  for (let i = 0; i < (t.r || 0); i++) [x, y] = [-y, x]
  const moved = point(x + t.x, y + t.y)
  if (p.tint) moved.tint = p.tint
  if (p.zone) moved.zone = turnZone(p.zone, t)
  return moved
}
// Areas are inclusive offsets from the lamp, independent of its wire and
// the chip's physical footprint. Transform offsets without translating them.
function turnZone(z, t) {
  const orientation = { r: t.r, flip: t.flip, x: 0, y: 0 }
  return {
    ...bounds([
      transform(point(z.left, z.top), orientation),
      transform(point(z.right, z.bottom), orientation),
    ]),
    auto: z.auto,
  }
}
export function containsLamp(area, lamp) {
  return area.left <= lamp.x && lamp.x <= area.right && area.top <= lamp.y && lamp.y <= area.bottom
}
export function setLampArea(d, lamp, area) {
  if (!lamp?.lamp || lamp.inside) throw Error('Choose a lamp on the current board.')
  if (!containsLamp(area, lamp)) throw Error('The area must include the lamp tile.')
  const zone = bounds([
    point(area.left - lamp.x, area.top - lamp.y),
    point(area.right - lamp.x, area.bottom - lamp.y),
  ])
  if (lamp.kind === 'port')
    return { ...d, ports: { ...d.ports, [lamp.name]: { ...d.ports[lamp.name], zone } } }
  return { ...d, nodes: d.nodes.map((n) => (n.id === lamp.owner ? { ...n, zone } : n)) }
}
function direction(i, t) {
  return ((t.flip ? 2 - i : i) + (t.r || 0) + 4) % 4
}
function turn(mask, t) {
  let m = mask & bridge
  for (let i = 0; i < 4; i++) if (mask & (1 << i)) m |= 1 << direction(i, t)
  return m
}
export function bounds(points) {
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (const { x, y } of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  return {
    left,
    right,
    top,
    bottom,
    x: Math.floor((left + right) / 2),
    y: Math.floor((top + bottom) / 2),
    w: right - left + 1,
    h: bottom - top + 1,
  }
}
// Which way a part's side faces: 'out', 'in' or null for a blank side.
// Switches and constants output on every side, level outputs and lamps take
// input on every side, NOT and Delay run from their back to their front, and
// a chip's terminal is open on every side not wired inside the chip.
export function side(cell, i) {
  if (!cell || cell.kind === 'wire') return null
  if (cell.inside) return cell.pin && cell.faces & (1 << i) ? (cell.source ? 'in' : 'out') : null
  if (cell.kind === 'port') return cell.source ? 'out' : 'in'
  if (cell.kind === 'lamp') return 'in'
  if (!cell.input || i === cell.dir) return 'out'
  return (i + 2) % 4 === cell.dir ? 'in' : null
}
// Whether cells laid out on their own could join a board, checked only
// where they land: the same errors a full layout would raise for overlap.
// Wire arms that meet the board are joined by place().
export function clash(board, cells, chips = []) {
  const wire = (v) => v?.kind === 'wire' && !v.inside
  // A chip needs its whole rectangle, checked as one piece.
  for (const { box: b } of chips)
    for (const id of chunksOver(b)) {
      const c = board.cells.chunks.get(id)
      if (!c) continue
      for (const r of c.regions || [])
        if (r.box.left <= b.right && b.left <= r.box.right && r.box.top <= b.bottom && b.top <= r.box.bottom)
          return 'That tile is occupied.'
      if (c.n) for (const v of c.cells) if (v && inBox(b, v.x, v.y)) return wire(v) ? 'A wire cannot run under a part.' : 'That tile is occupied.'
    }
  for (const c of cells) {
    const v = board.cells.get(key(c))
    if (v) return wire(v) !== wire(c) ? 'A wire cannot run under a part.' : 'That tile is occupied.'
  }
  return ''
}
// The sides of a tile that face out of a rectangle.
function outward(p, box) {
  return (
    (p.x === box.right ? 1 : 0) |
    (p.y === box.bottom ? 2 : 0) |
    (p.x === box.left ? 4 : 0) |
    (p.y === box.top ? 8 : 0)
  )
}
// Ports that would be buried inside the chip made from this design, where
// nothing outside could connect to them.
export function buried(s, d, lib) {
  if (s.panel) return []
  const board = layout(s, d, lib)
  return Object.keys(d.ports).filter((name) => !outward(d.ports[name], board.shape))
}
const cache = new WeakMap()
export function blueprint(c, lib) {
  if (!cache.has(c)) cache.set(c, layout(c, c.design, lib))
  return cache.get(c)
}
const spot = (x, y) => (x + 1048576) * 2097152 + (y + 1048576)
// The tile a chip has at (x, y) in its own coordinates, shared by every
// placement of that chip and turn.
export const chipTile = (e, x, y) => e.at.get(spot(x, y))
// Tiles are grouped in 32×32 chunks. A new layout shares every chunk it
// does not change with the layout it came from, so earlier boards (undo,
// previews) stay valid and an edit copies only the chunks it touches.
// Chunk numbers stay small integers for tiles within ±500,000 of the origin.
const chunkOf = (x, y) => ((x >> 5) + 16384) * 32768 + ((y >> 5) + 16384)
const slot = (x, y) => ((x & 31) << 5) | (y & 31)
// A chunk holding only chips' rectangles has no array of tiles.
const blank = () => ({ cells: null, n: 0, by: null, regions: null })
const inBox = (b, x, y) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
// A placed chip is one region: its rectangle, kept in every chunk it
// overlaps, and its tiles, which are the same for every placement of that
// chip and turn. A tile inside is made the first time something asks for it.
function view(R, x, y) {
  const local = spot(x - R.x, y - R.y)
  let v = R.views.get(local)
  if (v) return v
  const t = R.e.at.get(local)
  if (!t) return undefined
  v = { ...t, x, y, owner: R.id, prefix: R.id + '.' + t.rel }
  if (v.lamp) v.area = areaOf(v)
  R.views.set(local, v)
  return v
}
function areaOf(v) {
  const z = v.zone
  return z ? bounds([point(v.x + z.left, v.y + z.top), point(v.x + z.right, v.y + z.bottom)]) : bounds([v])
}
function lookup(c, x, y, quick) {
  if (!c) return undefined
  const v = c.cells?.[slot(x, y)]
  if (v || !c.regions) return v
  for (const R of c.regions) if (inBox(R.box, x, y)) return quick ? R.blocked : view(R, x, y)
  return undefined
}
// The chunks a rectangle overlaps.
function* chunksOver(b) {
  for (let cx = b.left >> 5; cx <= b.right >> 5; cx++)
    for (let cy = b.top >> 5; cy <= b.bottom >> 5; cy++) yield chunkOf(cx * 32, cy * 32)
}
// The occupied tiles of a layout, read like a Map keyed by "x,y". Iterating
// gives the tiles outside chips and chips' terminals; all() adds every tile
// inside the chips too.
class Cells {
  constructor(chunks, size) {
    this.chunks = chunks
    this.size = size
  }
  at(x, y) {
    return lookup(this.chunks.get(chunkOf(x, y)), x, y)
  }
  get(k) {
    if (typeof k !== 'string') return undefined
    const comma = k.indexOf(',')
    return this.at(+k.slice(0, comma), +k.slice(comma + 1))
  }
  has(k) {
    return this.get(k) !== undefined
  }
  *values() {
    for (const c of this.chunks.values()) if (c.n) for (const v of c.cells) if (v) yield v
  }
  // Every placed chip on the board.
  regions() {
    const found = new Set()
    for (const c of this.chunks.values()) if (c.regions) for (const R of c.regions) found.add(R)
    return [...found]
  }
  *all() {
    yield* this.values()
    for (const R of this.regions()) for (const t of R.e.list) yield view(R, t.x + R.x, t.y + R.y)
  }
  *keys() {
    for (const v of this.values()) yield v.x + ',' + v.y
  }
  // The cells inside a rectangle, reading only the chunks it overlaps. A
  // chip that reaches into it is given by one of its tiles there.
  *within(b) {
    const chips = new Set()
    for (const id of chunksOver(b)) {
      const c = this.chunks.get(id)
      if (!c) continue
      if (c.n) for (const v of c.cells) if (v && inBox(b, v.x, v.y)) yield v
      for (const R of c.regions || []) {
        if (chips.has(R)) continue
        const x = Math.max(b.left, R.box.left),
          y = Math.max(b.top, R.box.top)
        if (x > Math.min(b.right, R.box.right) || y > Math.min(b.bottom, R.box.bottom)) continue
        chips.add(R)
        const v = this.at(x, y)
        if (v) yield v
      }
    }
  }
  *entries() {
    for (const v of this.values()) yield [v.x + ',' + v.y, v]
  }
  [Symbol.iterator]() {
    return this.entries()
  }
  forEach(f) {
    for (const v of this.values()) f(v, v.x + ',' + v.y, this)
  }
}
// Writes to a copy of a layout's tiles, copying each chunk on first write.
function writer(prev) {
  const chunks = new Map(prev?.chunks),
    token = {}
  let size = prev ? prev.size : 0
  const find = (x, y) => chunks.get(chunkOf(x, y))
  function own(id) {
    let c = chunks.get(id)
    if (c?.by === token) return c
    c = c ? { cells: c.cells && c.cells.slice(), n: c.n, by: token, regions: c.regions } : { ...blank(), by: token }
    chunks.set(id, c)
    return c
  }
  function tidy(id, c) {
    if (!c.n && !c.regions) chunks.delete(id)
  }
  return {
    // Layout only needs to know that a tile inside a chip is taken and
    // connects to nothing, so one stand-in serves for all of them.
    get: (x, y) => lookup(find(x, y), x, y, true),
    slot: (x, y) => find(x, y)?.cells?.[slot(x, y)],
    chunk: (id) => chunks.get(id),
    set(cell) {
      const c = own(chunkOf(cell.x, cell.y)),
        i = slot(cell.x, cell.y)
      c.cells ||= new Array(1024).fill(undefined)
      if (!c.cells[i]) {
        c.n++
        size++
      }
      c.cells[i] = cell
    },
    remove(x, y) {
      if (!find(x, y)?.cells?.[slot(x, y)]) return
      const id = chunkOf(x, y),
        c = own(id)
      c.cells[slot(x, y)] = undefined
      size--
      c.n--
      tidy(id, c)
    },
    addRegion(R) {
      for (const id of chunksOver(R.box)) {
        const c = own(id)
        c.regions = c.regions ? [...c.regions, R] : [R]
      }
      size += R.e.list.length
    },
    removeRegion(R) {
      for (const id of chunksOver(R.box)) {
        const c = own(id),
          rest = c.regions.filter((r) => r !== R)
        c.regions = rest.length ? rest : null
        tidy(id, c)
      }
      size -= R.e.list.length
    },
    done: () => new Cells(chunks, size),
  }
}
// The tiles of a chip placed at the origin with a given turn, made once per
// chip and turn: its rectangle, its nested frames, its terminals and every
// tile inside it, keyed by position. Placements share them.
const shapes = new WeakMap()
function placed(n, c, lib) {
  if (!shapes.has(c)) shapes.set(c, new Map())
  const made = shapes.get(c),
    k = (n.r || 0) + (n.flip ? 'f' : '')
  if (made.has(k)) return made.get(k)
  const t = { x: 0, y: 0, r: n.r || 0, flip: !!n.flip }
  const sub = blueprint(c, lib),
    f = sub.shape
  const pos = (p) => transform(point(p.x - f.x, p.y - f.y), t)
  const frame = (b) => bounds([pos(point(b.left, b.top)), pos(point(b.right, b.bottom))])
  const box = frame(f)
  const frames = [{ ...box, name: c.name, depth: 1 }]
  for (const b of sub.frames) frames.push({ ...frame(b), name: b.name, depth: b.depth + 1 })
  const at = new Map(),
    list = [],
    terminals = [],
    lamps = []
  for (const v of sub.cells.all()) {
    const cell = {
      ...v,
      ...pos(v),
      inside: true,
      rel: v.prefix || '',
      pin: null,
      dir: direction(v.dir || 0, t),
      internal: turn(v.internal || 0, t) | turn(v.mask, t),
      inward: v.kind === 'port' ? turn(v.inside ? v.inward : v.mask, t) : 0,
      open: turn(v.open || 0, t),
      fault: turn(v.fault || 0, t),
      mask: 0,
    }
    delete cell.prefix
    delete cell.owner
    delete cell.mark
    delete cell.area
    if (v.zone) cell.zone = turnZone(v.zone, t)
    if (v.kind === 'wire' && t.r % 2) [cell.h, cell.v] = [v.v, v.h]
    if ((v.kind === 'port' && !v.inside) || v.exportAs) {
      // A chip is a solid rectangle. A terminal connects only on the sides
      // that face out of it, so a terminal off the edge cannot be reached.
      cell.faces = outward(cell, box)
      cell.terminal = v.exportAs || v.name
      delete cell.exportAs
      terminals.push(cell)
      at.set(spot(cell.x, cell.y), null)
      continue
    }
    list.push(cell)
    at.set(spot(cell.x, cell.y), cell)
    if (cell.lamp) lamps.push(cell)
  }
  // Empty tiles inside the rectangle still belong to the chip.
  for (let y = box.top; y <= box.bottom; y++)
    for (let x = box.left; x <= box.right; x++)
      if (!at.has(spot(x, y))) {
        const cell = { x, y, kind: 'fill', inside: true, rel: '', pin: null, mask: 0, internal: 0 }
        list.push(cell)
        at.set(spot(x, y), cell)
      }
  for (const [k, v] of at) if (!v) at.delete(k)
  const e = { box, frames, terminals, list, at, lamps }
  made.set(k, e)
  return e
}
// A chip placed by a node: its tiles moved to the node.
function region(n, e) {
  const move = (b) => ({
    ...b,
    left: b.left + n.x,
    right: b.right + n.x,
    top: b.top + n.y,
    bottom: b.bottom + n.y,
    x: b.x + n.x,
    y: b.y + n.y,
  })
  return {
    id: n.id,
    n,
    e,
    x: n.x,
    y: n.y,
    box: move(e.box),
    frames: e.frames.map((b) => ({ ...move(b), owner: n.id })),
    views: new Map(),
    blocked: { kind: 'fill', inside: true, pin: null, owner: n.id, mask: 0, internal: 0 },
  }
}
// A layout contains only occupied tiles. Nested cells retain their path into
// the simulator and their internal wire edges, separate from external pins.
export const layout = (s, d, lib) => relayout(null, s, d, lib)
const dx = [1, 0, -1, 0],
  dy = [0, 1, 0, -1]
const isWire = (v) => v?.kind === 'wire' && !v.inside
// How many arms a wire tile has.
export const arms = (m) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1)
// A cell joins nets through one or two channels: a bridge carries one per
// axis and a gate one for its input and one for its output.
function lane(v, i) {
  if (v.pin) return 0
  if (v.kind === 'gate') return v.input && i !== v.dir ? 1 : 0
  return v.mask & bridge && i % 2 ? 1 : 0
}
const laneCount = (v) => (v.kind === 'gate' ? (v.input ? 2 : 1) : v.kind === 'wire' && v.mask & bridge ? 2 : 1)
// The pin a channel names, and whether it drives its net.
function pinOf(v, l) {
  if (v.kind === 'gate') return l ? [v.input, false] : [v.out, true]
  if (!v.pin) return null
  if (v.inside) return [v.pin, !v.source]
  return [v.pin, v.kind === 'port' && v.source]
}
let epoch = 0
const sameValue = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
// Lay out a design by changing an earlier layout of the same level: tiles,
// ports and parts that differ are taken away and put back, and only the nets
// that touch them are traced again. With no earlier layout every tile is new.
export function relayout(prev, s, d, lib) {
  const old = prev?.source
  if (!old || old.s !== s || old.lampGrid !== d.lampGrid || old.lampPitch !== d.lampPitch || d.lampGrid === 'nested')
    prev = null
  const w = writer(prev?.cells),
    wires = prev ? { ...prev.wires } : {},
    changed = [],
    parts = new Map(),
    ports = {},
    gone = new Set(),
    base = ++epoch * 16
  // Marks on cells say what this layout has done with them: 1 near a change,
  // 2 and 4 traced through either channel, 8 made here and safe to change.
  const marks = (v) => {
    const m = v.mark - base
    return m >= 0 && m < 16 ? m : 0
  }
  const mark = (v, b) => (v.mark = base + (marks(v) | b))
  let lamps = prev ? prev.lamps : [],
    added = [],
    shrunk = false
  // Corners of chips placed by this layout, which may widen the board.
  const corners = []
  const onEdge = (b) => {
    const s = prev.shape
    return b.left <= s.left || b.right >= s.right || b.top <= s.top || b.bottom >= s.bottom
  }
  const touch = (x, y) => changed.push(x, y)
  function take(x, y) {
    const v = w.get(x, y)
    if (!v) return
    if (v.kind === 'gate') delete wires[v.input]
    else if (v.pin) delete wires[v.pin]
    const b = prev.shape
    if (x === b.left || x === b.right || y === b.top || y === b.bottom) shrunk = true
    w.remove(x, y)
    touch(x, y)
  }
  // A terminal lies inside its own chip's rectangle, already claimed.
  function put(cell, wire, terminal) {
    if (cell.lamp) {
      if (!cell.zone && cell.kind === 'port' && !cell.inside && d.lampPitch) cell.zone = pixelZone(d.lampPitch)
      const z = cell.zone
      cell.area = z
        ? bounds([point(cell.x + z.left, cell.y + z.top), point(cell.x + z.right, cell.y + z.bottom)])
        : bounds([cell])
      added.push(cell)
    }
    const there = terminal ? w.slot(cell.x, cell.y) : w.get(cell.x, cell.y)
    if (there) refuse(there, wire)
    w.set(cell)
    mark(cell, 8)
    touch(cell.x, cell.y)
  }
  function refuse(there, wire) {
    throw Error(wire || isWire(there) ? 'A wire cannot run under a part.' : 'That tile is occupied.')
  }
  // A chip needs its whole rectangle free.
  function claim(R) {
    const b = R.box
    for (const id of chunksOver(b)) {
      const c = w.chunk(id)
      if (!c) continue
      for (const r of c.regions || [])
        if (r.box.left <= b.right && b.left <= r.box.right && r.box.top <= b.bottom && b.top <= r.box.bottom)
          throw Error('That tile is occupied.')
      if (c.n) for (const v of c.cells) if (v && inBox(b, v.x, v.y)) refuse(v)
    }
  }
  // Take away whatever changed.
  const kept = new Set()
  if (prev) {
    for (const [name, p] of Object.entries(old.ports))
      if (!d.ports[name] || !sameValue(p, d.ports[name])) {
        take(p.x, p.y)
        gone.add(name)
      }
    for (const n of d.nodes) {
      const r = old.parts.get(n.id)
      if (r && !kept.has(n.id) && (r.n === n || sameValue(r.n, n)) && r.c === lib[n.type]) kept.add(n.id)
    }
    for (const [id, r] of old.parts) {
      if (kept.has(id)) continue
      gone.add(id)
      const R = r.region
      if (!R) take(r.n.x, r.n.y)
      else {
        for (const v of R.e.terminals) take(v.x + R.x, v.y + R.y)
        w.removeRegion(R)
        if (onEdge(R.box)) shrunk = true
      }
    }
    // A changed tile takes away only the wire there; a part on that spot
    // stays, so a wire written under it is refused as in a full layout.
    for (const [x, y] of changes(old.tiles, d.tiles)) if (isWire(w.get(x, y))) take(x, y)
    for (const [name, p] of Object.entries(old.ports)) if (!gone.has(name)) ports[name] = p
    if (gone.size) lamps = lamps.filter((v) => !gone.has(v.owner))
  }
  // Put back the new and changed parts, then the wires between them.
  for (const [name, p] of Object.entries(d.ports)) {
    if (Object.hasOwn(ports, name)) continue
    ports[name] = p
    const source = s.ins.includes(name)
    put({ ...p, kind: 'port', lamp: !!d.lampGrid && !source, name, source, pin: name, owner: name })
  }
  for (const n of d.nodes) {
    if (kept.has(n.id) && !parts.has(n.id)) {
      parts.set(n.id, old.parts.get(n.id))
      continue
    }
    // A repeated id is kept apart from the first part with it.
    const id = parts.has(n.id) ? n.id + '\0' + parts.size : n.id
    if (n.type === 'LAMP') {
      put({ ...n, kind: 'lamp', lamp: true, owner: n.id, pin: n.id + '.in' })
      parts.set(id, { n })
      continue
    }
    const c = lib[n.type]
    if (!c) {
      const g = primitives[n.type]
      const out = n.id + '.' + (g?.outs[0] || 'Y'),
        input = g ? n.id + '.' + g.ins[0] : null
      put({ ...n, owner: n.id, kind: 'gate', dir: direction(0, n), out, input })
      parts.set(id, { n })
      continue
    }
    const R = region(n, placed(n, c, lib))
    claim(R)
    w.addRegion(R)
    // Terminals get their links written below, so each placement has its own.
    for (const v of R.e.terminals)
      put(
        { ...v, x: v.x + n.x, y: v.y + n.y, owner: n.id, prefix: n.id + '.' + v.rel, pin: n.id + '.' + v.terminal },
        false,
        true,
      )
    for (const v of R.e.lamps) added.push(view(R, v.x + n.x, v.y + n.y))
    const b = R.box
    corners.push(point(b.left, b.top), point(b.right, b.bottom))
    parts.set(id, { n, c, region: R })
  }
  if (prev)
    for (const [x, y] of changes(old.tiles, d.tiles)) {
      const mask = d.tiles.at(x, y)
      if (mask !== undefined) put({ x, y, kind: 'wire', mask }, true)
    }
  else d.tiles.each((x, y, mask) => put({ x, y, kind: 'wire', mask }, true))
  // Everything next to a change may connect differently now.
  const around = []
  for (let j = 0; j < changed.length; j += 2)
    for (let i = -1; i < 4; i++) {
      const v = w.get(changed[j] + (i < 0 ? 0 : dx[i]), changed[j + 1] + (i < 0 ? 0 : dy[i]))
      if (!v || (v.inside && !v.pin) || marks(v) & 1) continue
      mark(v, 1)
      around.push(v)
    }
  // A cell is copied before it changes, since earlier layouts share it.
  function own(v) {
    if (marks(v) & 8) return v
    const copy = { ...v }
    w.set(copy)
    mark(copy, 8)
    return copy
  }
  for (let v of around) {
    v = w.get(v.x, v.y)
    if (isWire(v)) {
      // Every wire tile has two arms or more, and its arms are its only
      // connections. An arm into a wire meets that wire's arm, one into a
      // part's input or output joins it, one into empty space is an open
      // end, and one into a blank side is a fault.
      if (arms(v.mask) < 2) throw Error('A wire tile needs two arms.')
      let open = 0,
        fault = 0
      for (let i = 0; i < 4; i++) {
        if (!(v.mask & (1 << i))) continue
        const n = w.get(v.x + dx[i], v.y + dy[i])
        if (!n) open |= 1 << i
        else if (isWire(n)) {
          if (!(n.mask & (1 << ((i + 2) % 4)))) throw Error('Unpaired tile edge')
        } else if (!side(n, (i + 2) % 4)) fault |= 1 << i
      }
      if (open !== (v.open || 0)) own(v).open = open
      if (fault !== (v.fault || 0)) own(v).fault = fault
      // A row of bridges is drawn as one long bridge.
      let run = 0
      if (v.mask & bridge)
        for (const i of [0, 2]) if (w.get(v.x + dx[i], v.y + dy[i])?.mask & bridge && isWire(w.get(v.x + dx[i], v.y + dy[i]))) run |= 1 << i
      if (run !== (v.run || 0)) own(v).run = run
      continue
    }
    // Wires never share a tile with a part. A wire connects to a part's
    // input or output where an arm goes into it, and parts connect where an
    // output touches an input. Anything else that touches stays apart.
    let links = 0
    for (let i = 0; i < 4; i++) if (joined(v, i)) links |= 1 << i
    if (links !== v.mask) own(v).mask = links
  }
  // The neighbor a side of a cell connects to, if any.
  function joined(v, i) {
    const n = w.get(v.x + dx[i], v.y + dy[i])
    if (!n) return null
    const o = (i + 2) % 4
    // A wire joins only what its arms go into.
    if (isWire(v)) {
      if (!(v.mask & (1 << i))) return null
      return isWire(n) || side(n, o) ? n : null
    }
    const a = side(v, i)
    if (!a) return null
    if (isWire(n)) return n.mask & (1 << o) ? n : null
    if (n.owner === v.owner) return null
    const b = side(n, o)
    return (a === 'out' && b === 'in') || (a === 'in' && b === 'out') ? n : null
  }
  // Trace each net that touches a change and give it its drivers.
  const none = []
  for (const near of around)
    for (let l = 0; l < laneCount(near); l++) {
      const start = w.get(near.x, near.y)
      if (marks(start) & (2 << l)) continue
      mark(start, 2 << l)
      const net = [start, l],
        pins = []
      for (let j = 0; j < net.length; j += 2) {
        const v = net[j],
          lv = net[j + 1]
        const p = pinOf(v, lv)
        if (p) pins.push(p)
        for (let i = 0; i < 4; i++) {
          if (!isWire(v) && !side(v, i)) continue
          if (lane(v, i) !== lv) continue
          const n = joined(v, i)
          if (!n) continue
          const ln = lane(n, (i + 2) % 4)
          if (marks(n) & (2 << ln)) continue
          mark(n, 2 << ln)
          net.push(n, ln)
        }
      }
      const drivers = pins.filter((p) => p[1]).map((p) => p[0])
      drivers.sort()
      const value = drivers.length ? drivers : none
      for (const [name, source] of pins)
        if (!source) {
          if (drivers.length) wires[name] = drivers.length === 1 ? drivers[0] : drivers
          else delete wires[name]
        }
      for (let j = 0; j < net.length; j += 2) {
        const v = net[j],
          lv = net[j + 1]
        if (v.inside) continue
        if (v.kind === 'wire' || v.kind === 'lamp') {
          const c = own(w.get(v.x, v.y))
          if (lane(c, 0) === lv) c.h = value
          if (lane(c, 1) === lv) c.v = value
        } else if (v.kind === 'gate') {
          const c = own(w.get(v.x, v.y))
          c.h = [c.out]
          if (lv) c.v = value
          else if (!c.input) c.v = none
        } else own(w.get(v.x, v.y)).h = v.source ? [v.name] : value
      }
    }
  const cells = w.done()
  // Lamps whose tiles were copied are read again from the new layout.
  lamps = [...lamps, ...added].map((v) => cells.at(v.x, v.y))
  const frames = []
  for (const { region: R } of parts.values()) if (R) for (const b of R.frames) frames.push(b)
  let lampError
  if (d.lampGrid === 'nested') {
    try {
      const names = panelFor(s, ...s.panel).cells
      const pixels = orderedLamps(
        s,
        lamps.filter((v) => v.inside && v.pin && v.kind === 'port' && !v.source),
      )
      pixels.forEach((v, i) => {
        v.exportAs = names[i]
        wires[names[i]] = v.pin
      })
    } catch (e) {
      lampError = e.message
    }
  }
  let shape
  if (!prev || shrunk) {
    const all = [...cells.values()]
    for (const R of cells.regions()) all.push(point(R.box.left, R.box.top), point(R.box.right, R.box.bottom))
    shape = bounds(all)
  } else {
    shape = prev.shape
    const grown = corners.filter((p) => !inBox(shape, p.x, p.y))
    for (let j = 0; j < changed.length; j += 2) {
      const x = changed[j],
        y = changed[j + 1]
      if (x < shape.left || x > shape.right || y < shape.top || y > shape.bottom) grown.push(point(x, y))
    }
    if (grown.length)
      shape = bounds([point(shape.left, shape.top), point(shape.right, shape.bottom), ...grown])
  }
  const extent = lamps.length
    ? bounds([
        point(shape.left, shape.top),
        point(shape.right, shape.bottom),
        ...lamps.flatMap(({ area: a }) => [point(a.left, a.top), point(a.right, a.bottom)]),
      ])
    : shape
  // The tiles as they are now; the design's own tiles may still be written.
  const tiles = prev && !changed.length ? old.tiles : d.tiles.copy()
  const source = { s, lampGrid: d.lampGrid, lampPitch: d.lampPitch, ports, parts, tiles }
  return { cells, frames, lamps, lampError, wires, shape, extent, source }
}
export const footprint = (s, d, lib) => layout(s, d, lib).shape
export function segment(a, b) {
  const dx = Math.sign(b.x - a.x),
    dy = Math.sign(b.y - a.y)
  if (dx && dy) throw Error('Expected a straight segment')
  return Array.from({ length: 1 + Math.abs(b.x - a.x) + Math.abs(b.y - a.y) }, (_, i) =>
    point(a.x + dx * i, a.y + dy * i),
  )
}
export function expand(turns) {
  const path = [turns[0]]
  for (const p of turns.slice(1)) path.push(...segment(path.at(-1), p).slice(1))
  return path
}
// Parallel paths beside a path of turns: each straight leg is offset and
// consecutive legs meet at their corners. Lanes retain their ordering through both left and right turns.
export function lanes(turns, width, spacing = 1) {
  if (turns.length < 2) return []
  const horizontal = turns[0].y === turns[1].y
  const sign = horizontal ? Math.sign(turns[1].x - turns[0].x) : -Math.sign(turns[1].y - turns[0].y)
  return Array.from({ length: width }, (_, i) => {
    const offset = i * sign * spacing
    const path = turns.map((p, j) => {
      let { x, y } = p
      for (const k of [j - 1, j])
        if (k >= 0 && k < turns.length - 1) {
          const a = turns[k],
            b = turns[k + 1]
          if (a.x === b.x) x -= offset * Math.sign(b.y - a.y)
          else y += offset * Math.sign(b.x - a.x)
        }
      return point(x, y)
    })
    return expand(path)
  })
}
// The paths of a straight stroke of parallel wires, from one tile toward
// another along whichever axis is longer. Lanes are numbered from the top or
// the left, and keep that order through splits and turns.
//
// Pressed on wires running across the stroke, it branches from them: lane j
// leaves the j-th of those wires, counting from the pressed one toward the
// bottom or the right, at the j-th column or row. The other lanes cross it on
// bridges. A wire that ends short of its column is carried on to it, so a
// branch from the end of a bundle is a clean, nested turn. Elsewhere the
// lanes start side by side from the pressed tile.
// Lane positions for n wires `spacing` apart, centred on a cursor coordinate.
// When the lanes span an odd number of tiles their centre is a tile edge, so
// the nearest edge is taken rather than the tile the cursor is in.
export function centred(f, n, spacing = 1) {
  const span = (n - 1) * spacing,
    mid = span % 2 ? Math.floor(f) + 0.5 : Math.round(f)
  return Array.from({ length: n }, (_, j) => mid - span / 2 + j * spacing)
}
// Where a stroke from cursor position f (in tiles, fractions allowed) starts.
// In empty space n lanes start side by side across the stroke, which runs
// vertically if `vertical`. On wires the stroke starts on a diagonal: up to
// n tiles `spacing` apart, each down and right of the last, each on a wire,
// framing the tile under the cursor and centred on it as nearly as they fit.
// The wires there run along `bundle` ('x' or 'y'), or both ways at a corner,
// where the drag decides. A stroke across them joins wire j at the j'th
// tile, leftmost new wire to topmost wire. Where fewer wires fit on a
// diagonal than run straight through the cursor, the wires are too short to
// turn, and the stroke only carries those on.
export function brush(board, f, n, spacing = 1, vertical = false) {
  const h = point(Math.round(f.x), Math.round(f.y)),
    v = board.cells.get(key(h))
  // A wire tile with no arms is drawn on as if empty, so a stroke from it
  // carries it on.
  if (v?.kind !== 'wire' || v.inside || !(v.mask & 15)) {
    const along = vertical ? h.y : h.x
    const lanes = centred(vertical ? f.x : f.y, n, spacing)
    return { vertical, starts: lanes.map((c) => (vertical ? point(c, along) : point(along, c))) }
  }
  // Which ways a tile's wire runs: 1 across x, 2 across y.
  const ways = (x, y) => {
    const w = board.cells.at(x, y)
    return w?.kind === 'wire' && !w.inside ? (w.mask & 5 ? 1 : 0) | (w.mask & 10 ? 2 : 0) : 0
  }
  // A stroke across a bridge would join its other channel, a different
  // wire, so a diagonal never lands on one.
  const joins = (x, y) => (board.cells.at(x, y)?.mask & bridge ? 0 : ways(x, y))
  // The wires running straight through the cursor, as many as fit around it.
  const m = v.mask & 15
  const horizontal = m & 5 && !(m & 10) ? true : m & 10 && !(m & 5) ? false : vertical
  const way = horizontal ? 1 : 2,
    along = horizontal ? h.x : h.y,
    at = horizontal ? (a, c) => point(a, c) : (a, c) => point(c, a),
    c = horizontal ? h.y : h.x,
    fc = horizontal ? f.y : f.x
  // A stroke draws as many wires as it was asked for whenever the wires are
  // there: spacing sets how far apart the new wires run, and the wires taken
  // are that far apart too where enough of them are, else side by side.
  // Only wires too few for the brush give fewer.
  const steps = spacing > 1 ? [spacing, 1] : [1]
  let take = null
  for (let k = n; k > 0 && !take; k--)
    for (const gap of steps) {
      const span = (k - 1) * gap
      let best = Infinity
      for (let o = c - span; o <= c; o++) {
        if ((c - o) % gap) continue
        const lanes = Array.from({ length: k }, (_, j) => o + j * gap)
        if (!lanes.every((q) => ways(...xy(at(along, q))) & way)) continue
        const far = Math.abs(o + span / 2 - fc)
        if (far < best) (best = far), (take = lanes)
      }
      if (take) break
    }
  const stack = take.map((q) => at(along, q))
  // The longest diagonal on wires that frames the cursor, nearest it. Its
  // tiles are `spacing` apart along the wires, where the new wires leave
  // them, and `spacing` or one apart across them, as the wires taken are.
  let diag = null,
    both = 0
  const corner = ways(h.x, h.y) === 3
  const shapes = [[spacing, spacing, 3]]
  if (spacing > 1) shapes.push([spacing, 1, 1], [1, spacing, 2])
  for (let k = Math.min(n, 64); k >= take.length && !diag; k--)
    for (const [sx, sy, allow] of shapes) {
      let best = Infinity
      for (let x0 = h.x - (k - 1) * sx; x0 <= h.x; x0++)
        for (let y0 = h.y - (k - 1) * sy; y0 <= h.y; y0++) {
          let w = allow
          let through = false
          for (let j = 0; j < k && w; j++) {
            w &= joins(x0 + j * sx, y0 + j * sy)
            if (x0 + j * sx === h.x && y0 + j * sy === h.y) through = true
          }
          if (!w) continue
          // Ties go down and right, as centred() rounds. On a corner, the
          // diagonal through it comes first.
          const far =
            Math.hypot(x0 + ((k - 1) * sx) / 2 - f.x, y0 + ((k - 1) * sy) / 2 - f.y) + (corner && !through ? 1e6 : 0)
          if (far <= best) {
            best = far
            both = w
            diag = Array.from({ length: k }, (_, j) => point(x0 + j * sx, y0 + j * sy))
          }
        }
      if (diag) break
    }
  const bundle = horizontal ? 'x' : 'y'
  // Where the wires the brush asks for but cannot find would be, carrying
  // on the pattern of those it found.
  const more = (found, step) => Array.from({ length: n - found.length }, (_, j) => point(found.at(-1).x + (j + 1) * step.x, found.at(-1).y + (j + 1) * step.y))
  const gap = take.length > 1 ? take[1] - take[0] : spacing
  const stackMissing = more(stack, at(0, gap))
  if (!diag) return { bundle, along: stack, starts: stack, vertical: !horizontal, missing: stackMissing }
  const dstep = diag.length > 1 ? point(diag[1].x - diag[0].x, diag[1].y - diag[0].y) : point(spacing, spacing)
  return {
    missing: more(diag, dstep),
    alongMissing: stackMissing,
    // Running both ways, a corner, the drag decides which.
    bundle: both === 3 ? null : both === 1 ? 'x' : 'y',
    // Continuing along the wires starts each lane on its wire.
    alongBundle: bundle,
    along: stack,
    starts: diag,
    turns: true,
    vertical: both === 3 ? vertical : both === 1,
  }
}
const xy = (p) => [p.x, p.y]
// The paths of a stroke from cursor position f to tile `to`: plain lanes in
// empty space, and from wires either branches off them or their
// continuation, whichever way the drag mostly goes. A branch must clear the
// wires it leaves. Where it turns the end of the wires, the dead ends past
// each join that lie under the brush are dropped.
export function stroke(board, f, pointer, n, spacing = 1, vertical = false) {
  const paths = plan(board, f, pointer, n, spacing, vertical)
  check(board, paths)
  return paths
}
// A stroke's lanes may join other wires only at their ends, or where they
// run along a wire lying in their way. Passing the end, corner or junction
// of a wire would join it unseen, and two lanes reaching one wire would
// join each other: both are refused, with the tiles at fault.
function check(board, paths) {
  const trim = paths.trim || new Set(),
    conflicts = new Map(),
    label = new Map()
  let taken = false
  // The wire, as one channel of a bridge, that a tile's side belongs to.
  const node = (x, y, i, v) => x + ',' + y + (v.mask & bridge ? (i % 2 ? 'v' : 'h') : '')
  function net(p, i) {
    const v = board.cells.get(key(p)),
      start = node(p.x, p.y, i, v)
    if (label.has(start)) return label.get(start)
    const todo = [[p.x, p.y, i]]
    label.set(start, start)
    while (todo.length) {
      const [x, y, k] = todo.pop(),
        w = board.cells.at(x, y)
      for (let j = 0; j < 4; j++) {
        if (!(w.mask & (1 << j)) || (w.mask & bridge && j % 2 !== k % 2)) continue
        const n = board.cells.at(x + dirs[j].x, y + dirs[j].y)
        if (!isWire(n) || !(n.mask & (1 << ((j + 2) % 4)))) continue
        const id = node(n.x, n.y, (j + 2) % 4, n)
        if (label.has(id)) continue
        label.set(id, start)
        todo.push([n.x, n.y, (j + 2) % 4])
      }
    }
    return start
  }
  const reach = new Map()
  const touch = (id, j, p, designed) => {
    if (!reach.has(id)) reach.set(id, [])
    reach.get(id).push({ j, p, designed })
  }
  const dirOf = (p, q) => dirs.findIndex((v) => v.x === q.x - p.x && v.y === q.y - p.y)
  // A new tile joins any wire whose open end points at it, and the arms of
  // a new end or a clicked tile join a wire they go on into. Lanes join
  // other wires only at their ends, so an open end pointing at the middle of
  // a lane is refused; the lane's own neighbours along it are its own.
  const joins = (p, j, out, mid = false, own = []) => {
    for (let k = 0; k < 4; k++) {
      const q = step(p, k),
        n = board.cells.get(key(q)),
        o = (k + 2) % 4
      if (!isWire(n) || trim.has(key(q)) || own.some((r) => equal(r, q))) continue
      if (!(n.mask & (1 << o) || out & (1 << k))) continue
      if (mid) conflicts.set(key(p), p)
      else touch(net(q, o), j, p, false)
    }
  }
  paths.forEach((path, j) => {
    if (path.length < 2) {
      if (!path.length) return
      if (board.cells.get(key(path[0]))) {
        conflicts.set(key(path[0]), path[0])
        taken = true
      } else joins(path[0], j, paths.axis ?? 5)
      return
    }
    const i = dirs.findIndex((v) => v.x === path[1].x - path[0].x && v.y === path[1].y - path[0].y),
      along = i % 2 ? 10 : 5
    path.forEach((p, t) => {
      const v = board.cells.get(key(p))
      if (!v || trim.has(key(p))) return
      const end = t === 0 || t === path.length - 1
      if (!isWire(v)) {
        if (!end) conflicts.set(key(p), p)
        return
      }
      const m = v.mask & 15
      if (end) return touch(net(p, i), j, p, t === 0 ? !!paths.designed : !!paths.joined)
      if (v.mask & bridge || m === (15 ^ along)) return
      if (!(m & ~along)) return touch(net(p, i), j, p, false)
      conflicts.set(key(p), p)
    })
    path.forEach((p, t) => {
      if (board.cells.get(key(p))) return
      const out = t === 0 ? dirOf(path[1], p) : t === path.length - 1 ? dirOf(path[t - 1], p) : -1
      joins(p, j, out < 0 ? 0 : 1 << out, out < 0, [path[t - 1], path[t + 1]].filter(Boolean))
    })
  })
  let message = taken
    ? 'A single wire tile goes only on an empty tile; drag to draw from here.'
    : conflicts.size
      ? 'These wires would join the wires they pass.'
      : ''
  for (const list of reach.values()) {
    const lanes = new Set(list.map((r) => r.j))
    if (lanes.size < 2 || list.every((r) => r.designed)) continue
    for (const r of list) if (!r.designed) conflicts.set(key(r.p), r.p)
    message ||= 'These wires would join each other.'
  }
  if (!conflicts.size) return
  const e = Error(message)
  e.cells = [...conflicts.values()]
  e.paths = paths
  throw e
}
// Ending on wires that run across it, a stroke joins them just as one
// started there would, keeping to the lanes it started in.
function ending(board, f, pointer, h, n, spacing, vertical, lanesVertical, count) {
  const back = lanesVertical ? point(f.x, pointer.y) : point(pointer.x, f.y),
    r = brush(board, back, n, spacing, vertical)
  if (r.turns && r.starts.length === count && (r.bundle === null || r.bundle === (lanesVertical ? 'x' : 'y')))
    return plan(board, back, h, n, spacing, vertical, true)
  return null
}
// A refusal, with the lanes the stroke would draw and the tiles at fault, so
// it can be shown in place.
function fail(message, cells, paths) {
  const e = Error(message)
  e.cells = cells
  e.paths = paths
  return e
}
function plan(board, f, pointer, n, spacing, vertical, reversed = false) {
  const h = point(Math.round(f.x), Math.round(f.y)),
    to = point(Math.round(pointer.x), Math.round(pointer.y))
  // Which way a drag mostly goes, from the pointer's exact position.
  const dx = Math.abs(pointer.x - f.x),
    dy = Math.abs(pointer.y - f.y)
  let b = brush(board, f, n, spacing, vertical)
  // In empty space the stroke runs whichever way the drag mostly goes; R
  // only turns the brush shown before a drag.
  if (!b.along && (to.x !== h.x || to.y !== h.y)) {
    const v = dy === dx ? b.vertical : dy > dx
    if (v !== b.vertical) b = brush(board, f, n, spacing, v)
  }
  if (!b.along) {
    const end = b.vertical ? to.y : to.x
    // A click without a drag puts down the brush itself: one straight tile
    // per lane, running the way the stroke would.
    if (end === (b.vertical ? h.y : h.x)) {
      const click = b.starts.map((q) => [q])
      click.axis = b.vertical ? 10 : 5
      return click
    }
    const into = !reversed && ending(board, f, pointer, h, n, spacing, vertical, b.vertical, b.starts.length)
    if (into) return into
    return b.starts.map((s) => expand([s, b.vertical ? point(s.x, end) : point(end, s.y)]))
  }
  // Across wires along x the stroke runs in y, and the other way round.
  const bundle = b.bundle ?? (dy === dx ? (vertical ? 'x' : 'y') : dy > dx ? 'x' : 'y')
  const across = b.turns && (bundle === 'x' ? dy > dx : dx > dy)
  const at = bundle === 'x' ? (along, c) => point(along, c) : (along, c) => point(c, along)
  const A = (p) => (bundle === 'x' ? p.x : p.y),
    C = (p) => (bundle === 'x' ? p.y : p.x)
  if (!across) {
    // Carrying wires on runs along the ones through the cursor.
    const B = b.alongBundle ?? b.bundle,
      end = B === 'x' ? to.x : to.y
    if (end === (B === 'x' ? h.x : h.y)) return []
    const into = !reversed && ending(board, f, pointer, h, n, spacing, vertical, B === 'y', b.along.length)
    if (into) return into
    const paths = b.along.map((s) => expand([s, B === 'x' ? point(end, s.y) : point(s.x, end)]))
    paths.designed = true
    // A stroke never draws fewer wires than asked for.
    if (b.along.length < n) throw fail(few(b.along.length, n), b.alongMissing ?? b.missing, paths)
    return paths
  }
  const end = C(to),
    arms = bundle === 'x' ? 5 : 10,
    rows = b.starts.map(C),
    dir = Math.sign(end - C(h))
  const tiles = (p) => board.cells.get(key(p))
  // The rest of a wire past its join, if it is a dead end under the brush.
  const lo = A(b.starts[0]),
    hi = A(b.starts.at(-1)),
    trim = new Set()
  // Ending on wires running the same way, with a diagonal on the same
  // rows, the lanes join those too, turning their end just the same.
  const far = brush(board, at(A(f), C(pointer)), n, spacing, vertical)
  const meet =
    far.turns &&
    far.starts.length === b.starts.length &&
    (far.bundle === null || far.bundle === bundle) &&
    far.starts.every((s, j) => A(s) === A(b.starts[j]) && (dir > 0 ? C(s) > Math.max(...rows) : C(s) < Math.min(...rows)))
      ? far.starts
      : null
  for (const s of meet ? [...b.starts, ...meet] : b.starts)
    for (const step of [-1, 1]) {
      const stub = [],
        runs = (t) => t?.kind === 'wire' && !t.inside && !!(t.mask & arms)
      let q = A(s) + step
      for (; q >= lo && q <= hi && runs(tiles(at(q, C(s)))); q += step) stub.push(tiles(at(q, C(s))))
      // It must stop inside the brush, at an open end.
      const last = stub.at(-1)
      if (!last || runs(tiles(at(q, C(s)))) || tiles(at(q, C(s)))) continue
      if (stub.some((t) => t.mask !== arms)) continue
      for (const t of stub) trim.add(key(t))
    }
  const lanes = b.starts.map((s, j) => expand([s, meet ? meet[j] : at(A(s), end)]))
  lanes.trim = trim
  lanes.designed = true
  lanes.joined = !!meet
  // A turn must clear all the wires it leaves, so a short drag never leaves
  // half of one.
  if (end === C(h) || (dir > 0 ? end <= Math.max(...rows) : end >= Math.min(...rows))) {
    const short = lanes.filter((q) => q.length > 1 || end === C(h)).map((q) => q.at(-1))
    throw fail('Drag past the wires to take them off.', short, lanes)
  }
  if (b.starts.length < n) throw fail(few(b.starts.length, n), b.missing, lanes)
  // A lane may cross wires on bridges, but not end on one, which would
  // join it. It may end head-on on the open end of a wire facing it,
  // carrying that wire on.
  const ends = []
  const plain = (w) => w?.kind === 'wire' && !w.inside
  for (let j = 0; j < lanes.length; j++) {
    let lane = lanes[j]
    const i = dirs.findIndex((v) => v.x === Math.sign(lane[1].x - lane[0].x) && v.y === Math.sign(lane[1].y - lane[0].y)),
      along = i % 2 ? 10 : 5
    // The open end of a wire running along the lane, pointing back at it.
    const facing = (t) => {
      const w = tiles(lane[t])
      return plain(w) && !(w.mask & bridge) && (w.mask & 15) === along && !tiles(lane[t - 1]) && !trim.has(key(lane[t]))
    }
    // A lane dragged on past such an end, along that wire, meets it head-on
    // there: the rest is wire already.
    if (!meet)
      for (let t = 1; t < lane.length - 1; t++) {
        if (!facing(t)) continue
        if (lane.slice(t + 1).every((q) => plain(tiles(q)) && tiles(q).mask & (1 << ((i + 2) % 4))))
          lanes[j] = lane = lane.slice(0, t + 1)
        break
      }
    const last = tiles(lane.at(-1)),
      headOn = facing(lane.length - 1)
    if (!meet && !headOn && last && !trim.has(key(last)) && last.kind === 'wire') ends.push(lane.at(-1))
  }
  if (ends.length) throw fail('The wires would end on another wire here.', ends, lanes)
  return lanes
}
const few = (k, n) => (k === 1 ? 'Only 1 wire is' : 'Only ' + k + ' wires are') + ' here for a brush of ' + n + '.'
// A stroke's tiles each get arms toward the tiles before and after them
// along their lane, parts included. A lane's new end goes on one tile past
// the stroke, into whatever is there, and a click puts down straight tiles
// along paths.axis. An arm that meets a wire joins it, and so does a wire
// whose open end points at a new tile. A lane that starts or ends on a wire
// drops that wire's open ends, so carrying a wire on past its end turns it.
export function paint(d, board, paths) {
  const tiles = d.tiles.copy()
  // A stroke may first drop the dead ends of wires it turns.
  if (paths.trim?.size) erase({ tiles }, paths.trim)
  const isPart = (c) => !!c && (c.kind !== 'wire' || !!c.inside)
  const partAt = (p) => isPart(board.cells.get(key(p)))
  const dirOf = (p, q) => dirs.findIndex((v) => v.x === q.x - p.x && v.y === q.y - p.y)
  const before = new Set(),
    drop = [],
    outs = [],
    painted = new Set()
  for (const path of paths) for (const p of path) if (tiles.has(key(p))) before.add(key(p))
  // A wire a lane starts or ends on drops the arms that went into empty
  // tiles, other than the lane's own, so carrying a wire on past its end
  // turns it.
  for (const path of paths)
    if (path.length > 1)
      for (const [p, next] of [
        [path[0], path[1]],
        [path.at(-1), path.at(-2)],
      ]) {
        const m = tiles.get(key(p))
        if (m === undefined || m & bridge) continue
        for (let i = 0; i < 4; i++) {
          const q = step(p, i)
          if (m & (1 << i) && !equal(q, next) && !tiles.has(key(q)) && !partAt(q)) drop.push([key(p), i])
        }
      }
  for (const path of paths) {
    if (path.length === 1) {
      const p = path[0],
        k = key(p)
      if (partAt(p) || tiles.has(k)) continue
      tiles.set(k, paths.axis ?? 5)
      painted.add(k)
      continue
    }
    for (let j = 0; j < path.length; j++) {
      const p = path[j],
        k = key(p)
      if (partAt(p)) {
        // A stroke may start or end at a part, which its neighbour goes into.
        if (j && j < path.length - 1) throw Error('A wire cannot pass through a part.')
        continue
      }
      let mask = 0
      for (const q of [path[j - 1], path[j + 1]])
        if (q) {
          const i = dirOf(p, q)
          if (i < 0) throw Error('Wire tiles must share an edge.')
          mask |= 1 << i
        }
      const end = j === 0 || j === path.length - 1
      // A new end may go on into the tile past it, once the rest is laid.
      if (end && !before.has(k)) outs.push([k, (j === 0 ? dirOf(p, path[1]) + 2 : dirOf(path[j - 1], p)) % 4])
      const existing = tiles.get(k) || 0
      if ((mask === 5 && (existing & 15) === 10) || (mask === 10 && (existing & 15) === 5)) mask |= bridge
      else if (existing & bridge && mask !== 5 && mask !== 10 && j && j < path.length - 1)
        throw Error('A bridge must stay straight.')
      tiles.set(k, existing | mask)
      painted.add(k)
    }
  }
  // Arms that would now meet another lane go first, so a lane never joins
  // its neighbour through the wire it turned.
  const meets = ([k, i]) => painted.has(key(step(unpack(k), i)))
  for (const [k, i] of [...drop.filter(meets), ...drop.filter((x) => !meets(x))]) {
    const m = tiles.get(k)
    if (arms(m) > 2) tiles.set(k, m & ~(1 << i))
  }
  // A new end goes on into a wire or a part's input or output past it. Into
  // empty space or a blank side it goes on only when it would otherwise have
  // one arm, so a lane that meets a wire's open end from the side bends there
  // without a stub.
  for (const [k, o] of outs) {
    const p = unpack(k),
      q = step(p, o),
      c = board.cells.get(key(q)),
      m = tiles.get(k)
    let into = tiles.has(key(q)) || (isPart(c) && !!side(c, (o + 2) % 4)),
      count = arms(m)
    for (let i = 0; i < 4 && !into; i++)
      if (!(m & (1 << i)) && (tiles.get(key(step(p, i))) ?? 0) & (1 << ((i + 2) % 4))) count++
    if (into || count < 2) tiles.set(k, m | (1 << o))
  }
  // Arms that meet a wire join it, either way round.
  for (const k of painted) {
    const p = unpack(k)
    for (let i = 0; i < 4; i++) {
      const q = key(step(p, i)),
        n = tiles.get(q),
        o = 1 << ((i + 2) % 4)
      if (n === undefined) continue
      const m = tiles.get(k)
      if (m & (1 << i) && !(n & o)) tiles.set(q, n | o)
      else if (n & o && !(m & (1 << i))) tiles.set(k, m | (1 << i))
    }
  }
  return { ...d, tiles }
}
// Erase tiles, or with axes only some arms of a bridge. A wire whose arm
// went into an erased tile keeps it as an open end, unless it has arms to
// spare, so no tile is ever left with fewer than two. A wire whose arm meets
// a tile that stays but lost that side loses the arm, or is erased itself.
export function erase(d, keys, axes = new Map()) {
  const t = d.tiles
  const queue = [...keys].map((k) => [k, axes.get(k) ?? 15])
  while (queue.length) {
    const [k, bits] = queue.pop(),
      m = t.get(k)
    if (m === undefined) continue
    const left = m & 15 & ~bits
    const whole = !(bits !== 15 && m & bridge && arms(left) >= 2)
    if (whole) t.delete(k)
    else t.set(k, left)
    const removed = whole ? m & 15 : m & bits & 15,
      p = unpack(k)
    for (let i = 0; i < 4; i++) {
      if (!(removed & (1 << i))) continue
      const q = key(step(p, i)),
        n = t.get(q),
        o = 1 << ((i + 2) % 4)
      if (n === undefined || !(n & o)) continue
      if (!(n & bridge) && arms(n) > 2) t.set(q, n & ~o)
      else if (!whole) queue.push([q, n & bridge ? (i % 2 ? 10 : 5) : 15])
    }
  }
}
// The tiles of one port or part, read from the record its layout keeps.
export function ownedBy(board, owner) {
  const { ports, parts } = board.source,
    found = []
  if (ports[owner]) found.push(ports[owner])
  const r = parts.get(owner)
  // A chip is a solid rectangle, so its edge stands for all of it.
  const R = r?.region
  if (R) {
    const b = R.box
    for (let x = b.left; x <= b.right; x++) found.push(point(x, b.top), point(x, b.bottom))
    for (let y = b.top + 1; y < b.bottom; y++) found.push(point(b.left, y), point(b.right, y))
  } else if (r) found.push(r.n)
  return found.filter((p) => board.cells.at(p.x, p.y)?.owner === owner)
}
// The cells whose pins are among the given names, found through the parts
// that own them rather than by reading the board.
export function touching(board, names) {
  const { ports, parts } = board.source,
    found = []
  for (const owner of new Set([...names].map((k) => k.split('.')[0]))) {
    if (ports[owner]) found.push(board.cells.at(ports[owner].x, ports[owner].y))
    const r = parts.get(owner),
      R = r?.region
    if (R) for (const v of R.e.terminals) found.push(board.cells.at(v.x + R.x, v.y + R.y))
    else if (r) found.push(board.cells.at(r.n.x, r.n.y))
  }
  return found.filter(
    (v) => v && (v.inside ? names.has(v.pin) : [v.pin, v.out, v.input].some((k) => names.has(k))),
  )
}
// The tiles inside the chip at a path such as g1 or g1.h2.
export function insideChip(board, path) {
  const [first, ...rest] = path.split('.'),
    R = board.source.parts.get(first)?.region
  if (!R) return []
  const start = rest.length ? rest.join('.') + '.' : ''
  return R.e.list.filter((t) => t.rel.startsWith(start)).map((t) => board.cells.at(t.x + R.x, t.y + R.y))
}
// Counts over every tile, including those inside chips. A chip's own counts
// are made once for each chip and turn.
const tallies = new WeakMap()
function count(list, into = { tiles: 0, wires: 0, bridges: 0, nots: 0, delays: 0, gates: 0 }) {
  for (const v of list) {
    into.tiles++
    if (v.kind === 'wire') into.wires++
    if ((v.internal | v.mask) & bridge) into.bridges++
    if (v.type === 'NOT') into.nots++
    if (v.type === 'DELAY') into.delays++
    if (v.input) into.gates++
  }
  return into
}
export function tally(board) {
  const total = count(board.cells.values())
  for (const R of board.cells.regions()) {
    if (!tallies.has(R.e)) tallies.set(R.e, count(R.e.list))
    for (const [k, n] of Object.entries(tallies.get(R.e))) total[k] += n
  }
  return total
}
// A copied patch owns complete selected chips and the selected wire tiles
// with all their arms: an arm to anything left behind becomes an open end.
export function patch(d, board, keys, ports = true) {
  const part = empty(),
    owners = new Set()
  for (const k of keys) {
    const v = board.cells.get(k)
    if (v?.owner) owners.add(v.owner)
  }
  const chosen = new Set()
  for (const k of keys) if (board.cells.get(k) && !board.cells.get(k).owner) chosen.add(k)
  for (const owner of owners) for (const p of ownedBy(board, owner)) chosen.add(key(p))
  if (ports && d.lampGrid === true) part.lampGrid = true
  if (ports) for (const name of owners) if (d.ports[name]) part.ports[name] = d.ports[name]
  part.nodes = d.nodes.filter((n) => owners.has(n.id))
  // Moving a component leaves its track in place, its wires' ends pointing
  // at where it was.
  const tracks = [...chosen].filter((k) => !board.cells.get(k).owner)
  for (const k of tracks) part.tiles.set(k, d.tiles.get(k))
  // Erasing writes tile values only, so a shallow copy is enough.
  const rest = { ...d, ports: { ...d.ports }, tiles: tracks.length ? d.tiles.copy() : d.tiles }
  erase(rest, tracks)
  for (const name of Object.keys(part.ports)) delete rest.ports[name]
  rest.nodes = rest.nodes.filter((n) => !owners.has(n.id))
  return { part, rest, chosen }
}
export function place(base, part, t) {
  const d = { ...base, nodes: [...base.nodes], ports: { ...base.ports }, tiles: base.tiles.copy() }
  if (part.lampGrid) d.lampGrid = part.lampGrid
  for (const [name, p] of Object.entries(part.ports)) d.ports[name] = transform(p, t)
  const ids = new Set(d.nodes.map((n) => n.id))
  let serial = 1
  // A moved part keeps its id, so its connections can be compared before and
  // after. A copy whose id is taken gets the next free one.
  for (const n of part.nodes) {
    let id = n.id
    if (!id || ids.has(id)) {
      while (ids.has('g' + serial)) serial++
      id = 'g' + serial++
    }
    ids.add(id)
    d.nodes.push({
      ...n,
      ...transform(n, t),
      id,
      r: ((t.r || 0) + (t.flip ? -(n.r || 0) : n.r || 0) + 4) % 4,
      flip: !!n.flip !== !!t.flip,
    })
  }
  const put = []
  for (const [x, y, m] of part.tiles.cells()) {
    const target = transform(point(x, y), t)
    if (base.tiles.at(target.x, target.y) !== undefined) throw Error('Wire tile occupied.')
    d.tiles.setAt(target.x, target.y, turn(m, t))
    put.push(target)
  }
  // Where an arm of a placed wire meets a wire, or a wire's open end points
  // at a placed one, the two join.
  for (const p of put)
    for (let i = 0; i < 4; i++) {
      const q = step(p, i),
        n = d.tiles.at(q.x, q.y),
        m = d.tiles.at(p.x, p.y),
        o = 1 << ((i + 2) % 4)
      if (n === undefined) continue
      if (m & (1 << i) && !(n & o)) d.tiles.setAt(q.x, q.y, n | o)
      else if (n & o && !(m & (1 << i))) d.tiles.setAt(p.x, p.y, m | (1 << i))
    }
  return d
}
// Copies run right and down, or left and up for a negative sign.
export function repeatPart(s, part, lib, cols, rows, gapX = 0, gapY = 0, signX = 1, signY = 1) {
  const { w, h } = layout(s, part, lib).shape
  if (!Number.isFinite(w) || Object.keys(part.ports).length)
    throw Error('Choose a chip or a patch of circuitry.')
  const out = empty()
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const t = point(signX * x * (w + gapX), signY * y * (h + gapY))
      for (const n of part.nodes)
        out.nodes.push({ ...n, ...transform(n, t), id: 'g' + (out.nodes.length + 1) })
      for (const [tx, ty, m] of part.tiles.cells()) out.tiles.setAt(tx + t.x, ty + t.y, m)
    }
  return out
}

// Arrange external contacts on the matching tile of each slice. No hidden
// nets are added. Every connection comes from the ordinary docking rule.
