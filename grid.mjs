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
// where they land and at their edges: the same errors a full layout would
// raise for overlap and for wire edges that do not pair up.
export function clash(board, cells) {
  const at = new Map(cells.map((c) => [key(c), c]))
  const wire = (v) => v?.kind === 'wire' && !v.inside
  for (const c of cells) {
    const v = board.cells.get(key(c))
    if (v) return wire(v) !== wire(c) ? 'A wire cannot run under a part.' : 'That tile is occupied.'
  }
  for (const c of cells) {
    if (!wire(c)) continue
    for (let i = 0; i < 4; i++) {
      const n = board.cells.get(key(step(c, i))),
        o = (i + 2) % 4
      if (!wire(n) || at.has(key(n))) continue
      if (!(c.mask & (1 << i)) !== !(n.mask & (1 << o))) return 'Unpaired tile edge'
    }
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
// Tiles are grouped in 32×32 chunks. A new layout shares every chunk it
// does not change with the layout it came from, so earlier boards (undo,
// previews) stay valid and an edit copies only the chunks it touches.
// Chunk numbers stay small integers for tiles within ±500,000 of the origin.
const chunkOf = (x, y) => ((x >> 5) + 16384) * 32768 + ((y >> 5) + 16384)
const slot = (x, y) => ((x & 31) << 5) | (y & 31)
const blank = () => ({ cells: new Array(1024).fill(undefined), n: 0, by: null })
// The occupied tiles of a layout, read like a Map keyed by "x,y".
class Cells {
  constructor(chunks, size) {
    this.chunks = chunks
    this.size = size
  }
  at(x, y) {
    return this.chunks.get(chunkOf(x, y))?.cells[slot(x, y)]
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
    for (const c of this.chunks.values()) for (const v of c.cells) if (v) yield v
  }
  *keys() {
    for (const v of this.values()) yield v.x + ',' + v.y
  }
  // The cells inside a rectangle, reading only the chunks it overlaps.
  *within({ left, top, right, bottom }) {
    for (let cx = left >> 5; cx <= right >> 5; cx++)
      for (let cy = top >> 5; cy <= bottom >> 5; cy++) {
        const c = this.chunks.get(chunkOf(cx * 32, cy * 32))
        if (c)
          for (const v of c.cells)
            if (v && v.x >= left && v.x <= right && v.y >= top && v.y <= bottom) yield v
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
  let size = prev ? prev.size : 0,
    lastId = NaN,
    last
  function find(x, y) {
    const id = chunkOf(x, y)
    if (id !== lastId) {
      lastId = id
      last = chunks.get(id)
    }
    return last
  }
  function own(x, y) {
    let c = find(x, y)
    if (c?.by === token) return c
    c = c ? { cells: c.cells.slice(), n: c.n, by: token } : { ...blank(), by: token }
    chunks.set(lastId, c)
    return (last = c)
  }
  return {
    get: (x, y) => find(x, y)?.cells[slot(x, y)],
    set(cell) {
      const c = own(cell.x, cell.y),
        i = slot(cell.x, cell.y)
      if (!c.cells[i]) {
        c.n++
        size++
      }
      c.cells[i] = cell
    },
    remove(x, y) {
      if (!find(x, y)?.cells[slot(x, y)]) return
      const c = own(x, y)
      c.cells[slot(x, y)] = undefined
      size--
      if (!--c.n) {
        chunks.delete(lastId)
        lastId = NaN
      }
    },
    done: () => new Cells(chunks, size),
  }
}
// The tiles of one placed chip, positioned and turned. A chip that has not
// moved keeps the same tiles between layouts, so they are made once. The
// connection pass never writes to the inner tiles, only to the terminals,
// which every layout copies.
const serials = new WeakMap()
let serial = 0
const expansions = new Map()
let expanded = 0
function placed(n, c, lib) {
  if (!serials.has(c)) serials.set(c, ++serial)
  const k = serials.get(c) + '|' + n.id + '|' + n.x + '|' + n.y + '|' + (n.r || 0) + '|' + (n.flip ? 1 : 0)
  let e = expansions.get(k)
  if (e) {
    expansions.delete(k)
    expansions.set(k, e)
    return e
  }
  const sub = blueprint(c, lib),
    f = sub.shape
  const pos = (p) => transform(point(p.x - f.x, p.y - f.y), n)
  const frame = (b) => bounds([pos(point(b.left, b.top)), pos(point(b.right, b.bottom))])
  const box = frame(f)
  const frames = [{ ...box, owner: n.id, name: c.name, depth: 1 }]
  for (const b of sub.frames) frames.push({ ...frame(b), owner: n.id, name: b.name, depth: b.depth + 1 })
  const cells = [],
    terminals = [],
    own = new Set()
  const prefix = n.id + '.'
  for (const v of sub.cells.values()) {
    const cell = {
      ...v,
      ...pos(v),
      owner: n.id,
      inside: true,
      prefix: prefix + (v.prefix || ''),
      pin: null,
      dir: direction(v.dir || 0, n),
      internal: turn(v.internal || 0, n) | turn(v.mask, n),
      inward: v.kind === 'port' ? turn(v.inside ? v.inward : v.mask, n) : 0,
      mask: 0,
    }
    if (v.zone) cell.zone = turnZone(v.zone, n)
    if ((v.kind === 'port' && !v.inside) || v.exportAs) {
      // A chip is a solid rectangle. A terminal connects only on the sides
      // that face out of it, so a terminal off the edge cannot be reached.
      cell.faces = outward(cell, box)
      cell.pin = n.id + '.' + (v.exportAs || v.name)
      delete cell.exportAs
      terminals.push(cell)
    } else cells.push(cell)
    if (v.kind === 'wire' && n.r % 2) [cell.h, cell.v] = [v.v, v.h]
    own.add(spot(cell.x, cell.y))
  }
  // Empty tiles inside the rectangle still belong to the chip.
  for (let y = box.top; y <= box.bottom; y++)
    for (let x = box.left; x <= box.right; x++)
      if (!own.has(spot(x, y)))
        cells.push({ x, y, kind: 'fill', owner: n.id, inside: true, pin: null, mask: 0, internal: 0 })
  e = { frames, cells, terminals }
  expansions.set(k, e)
  expanded += cells.length
  // Keep recent placements only, up to a bounded number of tiles.
  for (const [old, x] of expansions) {
    if (expanded <= 400000 || old === k) break
    expansions.delete(old)
    expanded -= x.cells.length
  }
  return e
}
// A layout contains only occupied tiles. Nested cells retain their path into
// the simulator and their internal wire edges, separate from external pins.
export const layout = (s, d, lib) => relayout(null, s, d, lib)
const dx = [1, 0, -1, 0],
  dy = [0, 1, 0, -1]
const isWire = (v) => v?.kind === 'wire' && !v.inside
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
  function put(cell, wire, shared) {
    if (cell.lamp) {
      if (!cell.zone && cell.kind === 'port' && !cell.inside && d.lampPitch) cell.zone = pixelZone(d.lampPitch)
      const z = cell.zone
      cell.area = z
        ? bounds([point(cell.x + z.left, cell.y + z.top), point(cell.x + z.right, cell.y + z.bottom)])
        : bounds([cell])
      added.push(cell)
    }
    const there = w.get(cell.x, cell.y)
    if (there)
      throw Error(wire || isWire(there) ? 'A wire cannot run under a part.' : 'That tile is occupied.')
    w.set(cell)
    if (!shared) mark(cell, 8)
    touch(cell.x, cell.y)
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
      if (!r.e) take(r.n.x, r.n.y)
      else {
        for (const v of r.e.cells) take(v.x, v.y)
        for (const v of r.e.terminals) take(v.x, v.y)
      }
    }
    for (const [x, y] of changes(old.tiles, d.tiles)) take(x, y)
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
    const e = placed(n, c, lib)
    for (const cell of e.cells) put(cell, false, true)
    // Terminals get their links written below, so each layout has its own.
    for (const terminal of e.terminals) put({ ...terminal })
    parts.set(id, { n, c, e })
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
      for (let i = 0; i < 4; i++) {
        if (!(v.mask & (1 << i))) continue
        const n = w.get(v.x + dx[i], v.y + dy[i])
        if (isWire(n) && !(n.mask & (1 << ((i + 2) % 4)))) throw Error('Unpaired tile edge')
      }
      continue
    }
    // Wires never share a tile with a part. A wire end facing a part's input
    // or output side connects to it, and parts connect where an output
    // touches an input. Anything else that touches stays apart.
    let links = 0
    for (let i = 0; i < 4; i++) if (joined(v, i)) links |= 1 << i
    if (links !== v.mask) own(v).mask = links
  }
  // The neighbor a side of a cell connects to, if any.
  function joined(v, i) {
    const n = w.get(v.x + dx[i], v.y + dy[i])
    if (!n) return null
    const o = (i + 2) % 4
    if (isWire(v)) return isWire(n) || side(n, o) ? n : null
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
          if (isWire(v) ? !(v.mask & (1 << i)) : !side(v, i)) continue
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
  for (const { e } of parts.values()) if (e) for (const b of e.frames) frames.push(b)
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
  if (!prev || shrunk) shape = bounds(cells.values())
  else {
    shape = prev.shape
    const grown = []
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
// Offset each straight leg of the brush and intersect consecutive legs at
// their corners. Lanes retain their ordering through both left and right turns.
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
// Match the starting edge of the lane offset calculation used by paint.
export function brushCells(p, width, vertical, spacing = 1) {
  const next = step(p, vertical ? 1 : 0)
  return lanes([p, next], width, spacing).map((path) => path[0])
}
export function paint(d, board, paths) {
  const tiles = d.tiles.copy()
  for (const path of paths) {
    for (let j = 0; j < path.length; j++) {
      const p = path[j],
        k = key(p),
        cell = board.cells.get(k)
      let mask = 0
      for (const q of [path[j - 1], path[j + 1]])
        if (q) {
          const i = dirs.findIndex((v) => v.x === q.x - p.x && v.y === q.y - p.y)
          if (i < 0) throw Error('Wire tiles must share an edge.')
          mask |= 1 << i
        }
      if (!mask) continue
      const existing = tiles.get(k) || 0
      if ((cell && cell.kind !== 'wire') || cell?.inside) {
        // A stroke may start or end at a part, where its neighbor's end faces it.
        if (j && j < path.length - 1) throw Error('A wire cannot pass through a part.')
        continue
      } else if ((mask === 5 && existing === 10) || (mask === 10 && existing === 5)) mask |= bridge
      else if (existing & bridge && mask !== 5 && mask !== 10 && j && j < path.length - 1)
        throw Error('A bridge must stay straight.')
      tiles.set(k, existing | mask)
    }
  }
  return { ...d, tiles }
}
// Keep only some bits of a tile's mask, removing it once none are left.
function keep(tiles, k, bits) {
  const m = tiles.get(k) & bits
  if (m) tiles.set(k, m)
  else tiles.delete(k)
}
// Removing one arm of a bridge must never short its remaining channels.
export function erase(d, keys, axes = new Map()) {
  const pending = [...keys].map((k) => [k, axes.get(k) ?? 15])
  while (pending.length) {
    const [k, bits] = pending.pop(),
      p = unpack(k)
    const removed = d.tiles.get(k) & bits
    for (let i = 0; i < 4; i++)
      if (removed & (1 << i)) {
        const q = key(step(p, i))
        if (d.tiles.get(q) & bridge) pending.push([q, i % 2 ? 10 : 5])
        keep(d.tiles, q, 15 ^ (1 << ((i + 2) % 4)))
      }
    keep(d.tiles, k, 15 ^ bits)
  }
}
// The tiles of one port or part, read from the record its layout keeps.
export function ownedBy(board, owner) {
  const { ports, parts } = board.source,
    found = []
  if (ports[owner]) found.push(ports[owner])
  const r = parts.get(owner)
  if (r?.e) found.push(...r.e.cells, ...r.e.terminals)
  else if (r) found.push(r.n)
  return found.filter((p) => board.cells.at(p.x, p.y)?.owner === owner)
}
// A copied patch owns complete selected chips and internal edges only.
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
  // Moving a component leaves its track in place. A region containing
  // explicit wire tiles still carries the wiring between selected parts.
  const tracks = [...chosen].filter((k) => !board.cells.get(k).owner)
  if (tracks.length)
    for (const k of chosen) {
      const p = unpack(k)
      let m = 0
      for (let i = 0; i < 4; i++) if (d.tiles.get(k) & (1 << i) && chosen.has(key(step(p, i)))) m |= 1 << i
      if (m) part.tiles.set(k, m | (d.tiles.get(k) & bridge))
      else if (board.cells.get(k)?.kind === 'wire' && !board.cells.get(k).inside) part.tiles.set(k, 0)
    }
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
  for (const [x, y, m] of part.tiles.cells()) {
    const target = transform(point(x, y), t)
    if (base.tiles.at(target.x, target.y) !== undefined) throw Error('Wire tile occupied.')
    d.tiles.setAt(target.x, target.y, turn(m, t))
  }
  return d
}
// When both ends land on parallel banks, stagger the elbows across the
// available gap so every lane still ends at the corresponding terminal.
export function bankRoute(board, a, b, width, spacing = 1) {
  if (width === 1 || a.x === b.x || a.y === b.y) return null
  for (const vertical of [true, false]) {
    const axis = vertical ? 'x' : 'y',
      across = vertical ? 'y' : 'x'
    const delta = b[axis] - a[axis],
      sign = Math.sign(delta)
    if (Math.abs(delta) <= width) continue
    const rows = []
    for (let i = 0; i < width; i++) {
      const start = { ...a, [across]: a[across] + i * spacing },
        end = { ...b, [across]: b[across] + i * spacing }
      const valid = (p) => {
        const v = board.cells.get(key(p))
        return v?.pin || (v?.kind === 'gate' && !v.inside && v.dir % 2 === (vertical ? 0 : 1))
      }
      if (!valid(start) || !valid(end)) break
      const shift = b[across] > a[across] ? width - i - 1 : i
      const middle = a[axis] + sign * (Math.floor((Math.abs(delta) - width + 1) / 2) + shift)
      rows.push(expand([start, { ...start, [axis]: middle }, { ...end, [axis]: middle }, end]))
    }
    if (rows.length === width) return rows
  }
  return null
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
export function stackSlices(s, type, lib) {
  const c = lib[type],
    f = blueprint(c, lib).shape,
    p = c.design.ports
  if (p.Cin.y !== f.top || p.Cout.y !== f.bottom || p.Cin.x !== p.Cout.x)
    throw Error('Place Cin at the top and Cout directly below on the bottom edge of ' + c.name + '.')
  const d = empty(),
    width = c.name === 'FULL' ? 1 : 4,
    count = (s.outs.length - 1) / width
  function contact(name, k, i, dx, dy = 0) {
    const { x, y } = p[k]
    if (dx && x !== (dx < 0 ? f.left : f.right))
      throw Error(
        'Move ' +
          k +
          ' to the ' +
          (dx < 0 ? 'left' : 'right') +
          ' edge of ' +
          c.name +
          ' and verify it again.',
      )
    d.ports[name] = point(x + dx, y + i * f.h + dy)
  }
  for (let i = 0; i < count; i++) {
    d.nodes.push({ id: 'g' + (i + 1), type, x: f.x, y: f.y + i * f.h })
    for (let j = 0; j < width; j++)
      for (const k of ['A', 'B', 'S'])
        contact(
          k + (i * width + j),
          width === 1 ? (k === 'S' ? 'Sum' : k) : k + j,
          i,
          k === 'S' ? 1 : -1,
        )
  }
  contact('Cin', 'Cin', 0, 0, -1)
  contact('Cout', 'Cout', count - 1, 0, 1)
  d.wires = layout(s, d, lib).wires
  return d
}
