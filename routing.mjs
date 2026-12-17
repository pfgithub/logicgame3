import { dirs, layout, paint, point, key, step, bridge, side, copyDesign } from './grid.mjs'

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
  const ends = [cells.get(key(start)), cells.get(goal)]
  const foreign = (q) =>
    dirs.some((_, i) => {
      const n = cells.get(key(step(q, i)))
      return part(n) && !ends.includes(n) && !!side(n, (i + 2) % 4)
    })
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
      // A wire joins every part it touches, so a route keeps clear of all
      // but the two it connects.
      if (id !== goal && foreign(q)) continue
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
        // The terminal moves to the end of its new wire. The tile it leaves
        // becomes wire if anything besides the new wire joined it there,
        // and only if that wire would join nothing it did not join before.
        const was = view.cells.get(key(start)),
          next = dirs.findIndex((v) => v.x === path[1].x - start.x && v.y === path[1].y - start.y)
        d = paint(d, view, [path])
        const back = path.at(-2),
          end = dirs.findIndex((v) => v.x === target.x - back.x && v.y === target.y - back.y)
        d.tiles.delete(key(target))
        d.tiles.set(key(back), d.tiles.get(key(back)) & ~(1 << end))
        if (was.mask & ~(1 << next) & 15) {
          let mask = 0
          for (let i = 0; i < 4; i++) {
            const q = step(start, i),
              n = view.cells.get(key(q))
            if (n && n.kind !== 'wire' && side(n, (i + 2) % 4) && !(was.mask & (1 << i))) throw Error(fail)
            if (!d.tiles.has(key(q))) continue
            mask |= 1 << i
            d.tiles.set(key(q), d.tiles.get(key(q)) | (1 << ((i + 2) % 4)))
          }
          d.tiles.set(key(start), mask)
        }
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
