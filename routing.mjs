import { key, step, bridge, side } from './grid.mjs'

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
