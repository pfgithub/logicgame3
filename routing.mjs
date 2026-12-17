import { primitives } from './engine.mjs'
import { empty, layout, paint, point, key, step, bridge, side, copyDesign } from './grid.mjs'

// Search the shortest legal connection. A used track can only be crossed
// straight through. A source/destination can reuse its existing branch.
// Parts are never crossed: a route leaves and enters them through a terminal side.
export function route(board, start, end, limit = 14000) {
  const cells = board.cells,
    queue = [{ p: start }],
    seen = new Set([key(start)])
  const goal = key(end)
  const part = (v) => v && (v.kind !== 'wire' || v.inside)
  const allowed = (v, i) => !part(v) || !!side(v, i)
  for (let j = 0; j < queue.length && j < limit; j++) {
    const item = queue[j],
      p = item.p,
      k = key(p),
      v = cells.get(k)
    if (k === goal) {
      const path = []
      for (let n = item; n; n = n.prev) path.push(n.p)
      return path.reverse()
    }
    const horizontal = end.x >= p.x ? 0 : 2,
      vertical = end.y >= p.y ? 1 : 3
    const order =
      Math.abs(p.x - end.x) >= Math.abs(p.y - end.y) ? [horizontal, vertical] : [vertical, horizontal]
    for (const i of [...order, order[0] ^ 2, order[1] ^ 2]) {
      if (item.force !== undefined && i !== item.force) continue
      if (!allowed(v, i)) continue
      const q = step(p, i),
        id = key(q),
        next = cells.get(id)
      if (seen.has(id) || !allowed(next, i ^ 2)) continue
      let force
      if (id !== goal && next) {
        if (part(next)) continue
        if (next.mask === (i % 2 ? 5 : 10)) force = i
        else if (!(v?.mask & (1 << i))) continue
        else if (next.mask & bridge) force = i
      }
      seen.add(id)
      queue.push({ p: q, prev: item, force })
    }
  }
  return null
}

function convert(s, old, lib, scale) {
  let d = empty()
  const scaled = (p) => point(p.x * scale, p.y * scale)
  for (const [name, p] of Object.entries(old.ports)) d.ports[name] = scaled(p)
  d.nodes = old.nodes.map((n) => ({ ...n, ...scaled(n) }))
  const view = layout(s, d, lib),
    pin = new Map()
  for (const v of view.cells.values()) {
    if (v.pin) pin.set(v.pin, v)
    if (!v.inside && v.kind === 'gate') {
      pin.set(v.out, v)
      if (v.input) pin.set(v.input, v)
    }
  }
  for (const [to, drivers] of Object.entries(old.wires)) {
    for (const from of [drivers].flat()) {
      const a = pin.get(from),
        b = pin.get(to)
      if (!a || !b) throw Error('Unknown old pin')
      const board = layout(s, d, lib)
      if ([board.wires[to]].flat().includes(from)) continue
      // Start at the sink so multiple drivers can join its existing wire.
      const path = route(board, b, a)
      if (!path) throw Error('No tile route')
      d = paint(d, board, [path])
    }
  }
  const final = layout(s, d, lib)
  d.wires = final.wires
  const normalized = (w) =>
    JSON.stringify(
      Object.keys(w)
        .sort()
        .map((k) => [k, [w[k]].flat().sort()]),
    )
  if (normalized(old.wires) !== normalized(d.wires)) throw Error('Changed netlist')
  return d
}
// The old graph allowed physical overlaps. Import only layouts that reproduce
// the exact netlist, leaving the original IndexedDB record intact.
export function migrate(old, levels) {
  const db = { level: old.level, drafts: {}, lib: {}, wins: {}, extra: {}, serial: old.serial }
  let skipped = 0
  function attempt(s, d) {
    if (!d?.ports || d.nodes.length > 500) return null
    if (d.nodes.some((n) => !db.lib[n.type] && !primitives[n.type] && !['0', '1'].includes(n.type)))
      return null
    for (const scale of [1, 2, 4]) {
      try {
        return convert(s, d, db.lib, scale)
      } catch {
        /* try more space */
      }
    }
    return null
  }
  for (const [id, c] of Object.entries(old.lib)) {
    if (!c.design) continue
    const design = attempt(c, c.design)
    if (design) db.lib[id] = { ...c, design, shape: layout(c, design, db.lib).shape }
  }
  for (const group of ['wins', 'extra'])
    for (const [name, id] of Object.entries(old[group] || {})) {
      if (db.lib[id]) db[group][name] = id
      else skipped++
    }
  for (const [i, d] of Object.entries(old.drafts)) {
    if (+i === 0 && !old.wins.OR && !d.nodes.length && d.traces?.length === 1) continue
    const design = attempt(levels[i], d)
    if (design) db.drafts[i] = design
    else skipped++
  }
  return { db, skipped }
}

// Move exposed terminals out to a rectangular perimeter, preserving the
// exact directed netlist. Existing wires stay in place as approach tracks.
export function exposeSlice(s, design, lib) {
  const before = layout(s, design, lib),
    f = before.shape
  const normalize = (w) =>
    JSON.stringify(
      Object.keys(w)
        .sort()
        .map((k) => [k, [w[k]].flat().sort()]),
    )
  const nets = normalize(before.wires)
  const groups = [s.ins.filter((k) => k !== 'Cin'), s.outs.filter((k) => k !== 'Cout')]
  const ready =
    design.ports.Cin.y === f.top &&
    design.ports.Cout.y === f.bottom &&
    design.ports.Cin.x === design.ports.Cout.x &&
    groups.every((group, i) => group.every((k) => design.ports[k].x === (i ? f.right : f.left)))
  if (ready) return design
  const fail = 'No clear path to the edge. Leave a free approach beside each terminal, then try again.'
  for (const gap of [2, 5, 10]) {
    let d = copyDesign(design)
    const targets = { Cin: point(f.x, f.top - gap), Cout: point(f.x, f.bottom + gap) }
    for (const [i, names] of groups.entries()) {
      const ys = new Set()
      for (const k of names) {
        let y = d.ports[k].y
        while (ys.has(y)) y++
        ys.add(y)
        targets[k] = point(i ? f.right + gap : f.left - gap, y)
      }
    }
    try {
      for (const [name, target] of Object.entries(targets)) {
        const view = layout(s, d, lib),
          start = d.ports[name]
        const path = route(view, start, target)
        if (!path || path.length < 2) throw Error(fail)
        d = paint(d, view, [path])
        // The terminal moves to the end of its new wire. The tile it leaves
        // joins the new wire to every wire end that faced the terminal.
        d.tiles.delete(key(target))
        let mask = 0
        for (let i = 0; i < 4; i++) {
          const q = step(start, i)
          if ((q.x === path[1].x && q.y === path[1].y) || d.tiles.get(key(q)) & (1 << ((i + 2) % 4)))
            mask |= 1 << i
        }
        d.tiles.set(key(start), mask)
        d.ports[name] = target
      }
      const after = layout(s, d, lib)
      d.wires = after.wires
      if (
        normalize(d.wires) === nets &&
        after.shape.top === targets.Cin.y &&
        after.shape.bottom === targets.Cout.y &&
        groups.every((group, i) =>
          group.every((k) => d.ports[k].x === (i ? after.shape.right : after.shape.left)),
        )
      )
        return d
    } catch {
      /* Retry with more space for bends. */
    }
  }
  throw Error(fail)
}
