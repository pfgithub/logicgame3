import { point, key, dirs, step, layout } from './grid.mjs'

// Dragging a wired part keeps its connections. The move is one axis at a
// time. Wires along that axis grow behind the part and shrink in front of
// it. A wire leaving sideways slides its straight run up to the first bend,
// and the arm past that bend grows or shrinks. Anything else blocks the move.

const opposite = (i) => (i + 2) % 4
const straight = (i) => (1 << i) | (1 << opposite(i))

// Cells of one part, the wire ends that face it, and the other parts that
// connect to it by touching.
function footprintOf(board, d, owner) {
  const cells = [...board.cells.values()].filter((v) => v.owner === owner)
  const keys = new Set(cells.map(key))
  const attachments = [],
    contacts = []
  for (const c of cells)
    for (let j = 0; j < 4; j++) {
      const n = step(c, j),
        v = board.cells.get(key(n))
      if (!v) continue
      if (v.kind === 'wire' && !v.inside) {
        if (d.tiles[key(n)] & (1 << opposite(j))) attachments.push({ c, j, n })
      } else if (v.owner !== owner && c.mask & (1 << j)) contacts.push({ c, j, n })
    }
  return { cells, keys, attachments, contacts }
}

export function isAttached(board, d, owner) {
  const { attachments, contacts } = footprintOf(board, d, owner)
  return attachments.length + contacts.length > 0
}

// A plain wire tile: on the wire layer, not under a part, not a bridge.
function plain(board, d, p, mask) {
  const v = board.cells.get(key(p))
  return v?.kind === 'wire' && !v.inside && d.tiles[key(p)] === mask
}

// Move the part one tile in direction i. Returns the next design or throws
// an Error that explains what blocks the move.
export function stretchStep(s, d, lib, board, owner, i) {
  const v = dirs[i]
  const shift = (p) => point(p.x + v.x, p.y + v.y)
  const { cells, keys, attachments, contacts } = footprintOf(board, d, owner)
  if (!cells.length) throw Error('Nothing to move.')
  const removes = new Set()
  const writes = new Map()
  const write = (p, mask) => {
    const k = key(p)
    if (writes.has(k)) throw Error('The wires would overlap.')
    writes.set(k, mask)
  }
  for (const { c, j, n } of attachments) {
    if (j === i) {
      // The wire in front shortens by one tile.
      if (!plain(board, d, n, straight(i))) throw Error('A wire in front turns or branches here.')
      removes.add(key(n))
    } else if (j === opposite(i)) {
      // The wire behind grows into the tile the part leaves.
      write(c, straight(i))
    } else {
      // A sideways wire slides its straight run up to the first bend.
      const run = []
      let t = n
      while (plain(board, d, t, straight(j))) {
        run.push(t)
        t = step(t, j)
      }
      const forward = (1 << opposite(j)) | (1 << i),
        backward = (1 << opposite(j)) | (1 << opposite(i))
      if (plain(board, d, t, forward)) {
        // The bend moves onto the next tile of its arm, which must be straight.
        const f = shift(t)
        if (!plain(board, d, f, straight(i))) throw Error('A wire turns again right after its bend.')
        removes.add(key(f))
        write(f, forward)
      } else if (plain(board, d, t, backward)) {
        write(shift(t), backward)
        write(t, straight(i))
      } else throw Error('A wire leaving the side reaches a junction or a part before it bends.')
      removes.add(key(t))
      for (const r of run) {
        removes.add(key(r))
        write(shift(r), straight(j))
      }
    }
  }
  // New positions must be free, or freed by this same move.
  const free = (k) => keys.has(k) || removes.has(k) || (!board.cells.has(k) && !d.tiles[k])
  // A touching connection acts as a wire of length zero. Moving away leaves a
  // wire tile in the gap: straight when the contact is behind, a bend when it
  // is beside. The tile must be one the part actually leaves.
  for (const { c, j } of contacts) {
    if (j === i) continue
    if (keys.has(key(point(c.x - v.x, c.y - v.y))))
      throw Error('A part touching the side would come loose.')
    write(c, (1 << j) | (1 << i))
  }
  for (const c of cells) {
    const k = key(shift(c))
    if (!free(k) || writes.has(k)) throw Error('Something is in the way.')
  }
  for (const k of writes.keys()) if (!free(k)) throw Error('A sliding wire would hit something.')
  const tiles = { ...d.tiles }
  for (const k of removes) delete tiles[k]
  for (const [k, m] of writes) tiles[k] = m
  const next = { ...d, tiles, ports: { ...d.ports }, nodes: d.nodes.map((n) => n) }
  if (next.ports[owner]) next.ports[owner] = { ...next.ports[owner], ...shift(next.ports[owner]) }
  else next.nodes = next.nodes.map((n) => (n.id === owner ? { ...n, ...shift(n) } : n))
  let after
  try {
    after = layout(s, next, lib)
  } catch {
    throw Error('Something is in the way.')
  }
  if (JSON.stringify(sorted(after.wires)) !== JSON.stringify(sorted(board.wires)))
    throw Error('That would change a connection.')
  next.wires = after.wires
  return { d: next, board: after }
}

function sorted(wires) {
  return Object.fromEntries(
    Object.entries(wires)
      .map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}

// Steps along one direction, computed lazily and cached for a drag.
export function stretcher(s, d, lib, owner) {
  const base = layout(s, d, lib)
  const chains = new Map()
  return function to(i, count) {
    if (!chains.has(i)) chains.set(i, { states: [{ d, board: base }], error: null })
    const chain = chains.get(i)
    while (chain.states.length <= count && !chain.error) {
      const last = chain.states.at(-1)
      try {
        chain.states.push(stretchStep(s, last.d, lib, last.board, owner, i))
      } catch (e) {
        chain.error = e.message
      }
    }
    const reached = Math.min(count, chain.states.length - 1)
    return { ...chain.states[reached], reached, error: reached < count ? chain.error : null }
  }
}

