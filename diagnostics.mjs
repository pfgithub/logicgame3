import { bridge, key, step } from './grid.mjs'

// Build only on a compiler error. A vertex is a conducting part of a tile.
// Keep the two halves of gates, chip boundaries and bridge lanes distinct.
export function traceFeedback(board) {
  const parts = new Map(),
    vertices = [],
    arcs = []
  function vertex(cell) {
    const v = { cell, links: [] }
    vertices.push(v)
    return v
  }
  // Every tile, including those inside chips.
  const all = [...board.cells.all()]
  for (const c of all) {
    const k = key(c)
    const a = vertex(c)
    let sides = [a, a, a, a]
    if (c.kind === 'gate' && c.input) {
      const b = vertex(c)
      sides[c.dir] = b
      if (c.type === 'NOT' || c.type === 'DIODE') arcs.push([a, b])
    } else if (c.kind === 'port' && c.inside) {
      const b = vertex(c)
      sides = sides.map((_, i) => (c.inward & (1 << i) ? b : a))
      arcs.push(c.source ? [a, b] : [b, a])
    } else if ((c.mask | c.internal) & bridge) {
      const b = vertex(c)
      sides = [a, b, a, b]
    }
    parts.set(k, sides)
  }
  // A wire's sides that join: its arms, and the part sides it touches.
  const conducts = (c) => c.mask | c.internal | (c.reach || 0)
  for (const c of all)
    for (let i = 0; i < 2; i++) {
      const k = key(c)
      if (!(conducts(c) & (1 << i))) continue
      // Both sides must conduct: a wire can end against a blank side.
      const n = board.cells.get(key(step(c, i)))
      if (!n || !(conducts(n) & (1 << (i + 2)))) continue
      const a = parts.get(k)[i],
        b = parts.get(key(n))?.[i + 2]
      if (b) {
        a.links.push(b)
        b.links.push(a)
      }
    }
  // Collapse wire branches before looking for a directed cycle. A plain
  // closed piece of copper does not imply combinational feedback.
  const nets = []
  for (const v of vertices) {
    if (v.net) continue
    const net = { edges: [], degree: 0 }
    nets.push(net)
    v.net = net
    const queue = [v]
    for (const p of queue)
      for (const q of p.links)
        if (!q.net) {
          q.net = net
          queue.push(q)
        }
  }
  for (const [a, b] of arcs) {
    a.net.edges.push({ a, b, to: b.net })
    b.net.degree++
  }
  const free = nets.filter((n) => !n.degree)
  for (const n of free) for (const { to } of n.edges) if (!--to.degree) free.push(to)
  // Search short cycles first. Bound the total search on very large boards.
  let best,
    budget = 150000
  const live = nets.filter((n) => n.degree)
  for (const start of live) {
    if (budget <= 0 || best?.length === 1) break
    const queue = [start]
    start.seen = start
    start.depth = 0
    search: for (const n of queue) {
      if (--budget < 0 || n.depth + 1 >= best?.length) break
      for (const e of n.edges) {
        if (e.to === start) {
          best = [e]
          for (let t = n; t !== start; t = t.prev.a.net) best.push(t.prev)
          best.reverse()
          break search
        }
        if (e.to.seen === start) continue
        e.to.seen = start
        e.to.prev = e
        e.to.depth = n.depth + 1
        queue.push(e.to)
      }
    }
  }
  if (!best && live.length) {
    for (const n of live) for (const e of n.edges) e.to.prev = e
    let n = live[0]
    while (!n.mark) {
      n.mark = true
      n = n.prev.a.net
    }
    const first = n
    best = []
    do {
      best.push(n.prev)
      n = n.prev.a.net
    } while (n !== first)
    best.reverse()
  }
  if (!best) return []
  const path = []
  for (const [i, { b }] of best.entries()) {
    const target = best[(i + 1) % best.length].a
    const queue = [target]
    target.visited = true
    for (const p of queue) {
      if (p === b) break
      for (const q of p.links)
        if (!q.visited) {
          q.visited = true
          q.toward = p
          queue.push(q)
        }
    }
    for (let v = b; v !== target; v = v.toward) path.push(v.cell)
  }
  return path
}
