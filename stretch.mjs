import { point, key, dirs, step, layout, relayout, side, ownedBy } from './grid.mjs'

// Dragging a wired part keeps its connections. The move is one axis at a
// time. Wires along that axis grow behind the part and shrink in front of
// it. A wire leaving sideways slides its straight run up to the first bend,
// and the arm past that bend grows or shrinks. Anything else blocks the move.

const opposite = (i) => (i + 2) % 4
const straight = (i) => (1 << i) | (1 << opposite(i))

const isWire = (v) => v?.kind === 'wire' && !v.inside
// The group being moved: whole parts for any selected tile of a part, plus
// selected wire tiles. Returns its cells, the outside wires that connect to
// it, and the outside parts that connect to it by touching. Arms run only
// between wire tiles, so a wire and a part are joined by touching.
function footprintOf(board, d, group) {
  const picked = typeof group === 'string' ? null : new Set(group)
  const owners = new Set((picked ? [...picked].map((k) => board.cells.get(k)?.owner) : [group]).filter(Boolean))
  const cells = [...owners].flatMap((o) => ownedBy(board, o).map((p) => board.cells.at(p.x, p.y)))
  if (picked) for (const k of picked) if (isWire(board.cells.get(k))) cells.push(board.cells.get(k))
  const keys = new Set(cells.map(key))
  const attachments = [],
    contacts = []
  for (const c of cells)
    for (let j = 0; j < 4; j++) {
      const n = step(c, j),
        q = key(n),
        v = board.cells.get(q)
      if (!v || keys.has(q) || owners.has(v.owner)) continue
      if (isWire(c)) {
        // A selected wire joins outside wires by its arms, and parts by
        // touching them.
        if (isWire(v)) {
          if (d.tiles.at(c.x, c.y) & (1 << j)) attachments.push({ c, j, n })
        } else if (c.reach & (1 << j)) contacts.push({ c, j, n, wire: true })
      } else if (isWire(v)) {
        if (v.reach & (1 << opposite(j))) attachments.push({ c, j, n })
      } else if (c.mask & (1 << j)) contacts.push({ c, j, n })
    }
  return { cells, keys, owners, attachments, contacts }
}

export function isAttached(board, d, group) {
  const { attachments, contacts } = footprintOf(board, d, group)
  return attachments.length + contacts.length > 0
}

// A plain wire tile: on the wire layer, not under a part, not a bridge.
function plain(board, d, p, mask) {
  const v = board.cells.get(key(p))
  return v?.kind === 'wire' && !v.inside && d.tiles.at(p.x, p.y) === mask
}

// Move the part k tiles in direction i, straight from the starting board, so
// only connections the board already had are carried along. Throws an Error
// when something blocks the way. A move that is clear but would connect or
// disconnect something is returned with changed set, so a drag can pass it.
export function stretchJump(s, d, lib, board, group, i, k) {
  const v = dirs[i]
  const at = (p, t) => point(p.x + v.x * t, p.y + v.y * t)
  const { cells, keys, owners, attachments, contacts } = footprintOf(board, d, group)
  if (!cells.length) throw Error('Nothing to move.')
  const removes = new Set()
  const writes = new Map()
  const write = (p, mask) => {
    const q = key(p)
    if (writes.has(q)) throw Error('The wires would overlap.')
    writes.set(q, mask)
  }
  const free = (q) => keys.has(q) || owners.has(board.cells.get(q)?.owner) || removes.has(q) || (!board.cells.has(q) && !d.tiles.get(q))
  // Arms to add to (or, negative, take from) tiles outside the group, and
  // to the group's own wires once carried.
  const arms = new Map()
  const arm = (p, bits) => arms.set(key(p), (arms.get(key(p)) || 0) + bits)
  // A connection behind or beside the group grows a wire through the tiles
  // it leaves. Its arms run between its own tiles, to a wire it starts from
  // and to a carried wire it reaches; a part at either end is touched.
  const grow = (c, j, n) => {
    const fromWire = isWire(board.cells.get(key(n))),
      toWire = isWire(c)
    for (let t = 0; t < k; t++) {
      if (keys.has(key(at(c, t - k)))) throw Error('A part touching the side would come loose.')
      let mask = 0
      if (t > 0) mask |= 1 << opposite(i)
      if (t < k - 1 || toWire) mask |= 1 << i
      if (t === 0 && fromWire) mask |= 1 << j
      write(at(c, t), mask)
    }
    if (toWire && !(d.tiles.at(c.x, c.y) & (1 << opposite(i)))) arm(at(c, k), 1 << opposite(i))
  }
  for (const { c, j, n } of attachments) {
    // A part touches its wire's end, a tile whose only arm points away; a
    // selected wire runs straight into it.
    const touch = !isWire(c),
      end = touch ? 1 << j : straight(j)
    if (j === i) {
      // The wire in front shortens, one straight tile per step. Where it
      // ends, the part goes on to touch what the wire touched.
      let ended = false
      for (let t = 0; t < k && !ended; t++) {
        const back = t || !touch ? 1 << opposite(i) : 0
        if (!plain(board, d, at(n, t), back | (1 << i))) {
          if (!plain(board, d, at(n, t), back)) throw Error('A wire in front turns or branches here.')
          ended = true
        }
        removes.add(key(at(n, t)))
      }
      // Its new end then touches the part, with no arm toward it. A
      // carried wire keeps its arm, so the end keeps the arm that meets it.
      if (!ended && touch) arm(at(n, k), -(1 << opposite(i)))
    } else if (j === opposite(i)) {
      grow(c, j, n)
      if (touch) arm(n, 1 << opposite(j))
    } else {
      // A sideways wire slides its straight run up to the first bend.
      const run = []
      let b = n
      while (plain(board, d, b, b === n ? end : straight(j))) {
        run.push(b)
        b = step(b, j)
      }
      const forward = (1 << opposite(j)) | (1 << i),
        backward = (1 << opposite(j)) | (1 << opposite(i))
      removes.add(key(b))
      if (plain(board, d, b, forward)) {
        // The bend moves along its arm, which must stay straight that far.
        for (let t = 1; t <= k; t++) {
          if (!plain(board, d, at(b, t), straight(i)))
            throw Error('A wire turns again right after its bend.')
          removes.add(key(at(b, t)))
        }
        write(at(b, k), forward)
      } else if (plain(board, d, b, backward)) {
        for (let t = 0; t < k; t++) write(at(b, t), straight(i))
        write(at(b, k), backward)
      } else throw Error('A wire leaving the side reaches a junction or a part before it bends.')
      for (const r of run) {
        removes.add(key(r))
        for (let t = 1; t < k; t++)
          if (!free(key(at(r, t)))) throw Error('A sliding wire would hit something.')
        write(at(r, k), r === n ? end : straight(j))
      }
    }
  }
  // A touching connection acts as a wire of length zero. A selected wire
  // touching a part beside it could not keep touching it.
  for (const { c, j, n, wire } of contacts) {
    if (j === i) continue
    if (wire && j !== opposite(i)) throw Error('A selected wire touching a part beside it would come loose.')
    grow(c, j, n)
  }
  // The part sweeps every tile on its way, so it never jumps over anything.
  const landing = new Set(cells.map((c) => key(at(c, k))))
  for (const c of cells)
    for (let t = 1; t <= k; t++) {
      const q = key(at(c, t))
      if (!free(q) || (t === k && writes.has(q))) throw Error('Something is in the way.')
    }
  for (const q of writes.keys())
    if (!free(q) || landing.has(q)) throw Error('A sliding wire would hit something.')
  const tiles = d.tiles.copy()
  const carried = cells.filter(isWire).map((c) => [key(at(c, k)), d.tiles.at(c.x, c.y)])
  for (const c of cells) if (isWire(c)) tiles.deleteAt(c.x, c.y)
  for (const q of removes) tiles.delete(q)
  for (const [q, m] of writes) tiles.set(q, m)
  for (const [q, m] of carried) tiles.set(q, m)
  for (const [q, m] of arms) tiles.set(q, m > 0 ? tiles.get(q) | m : tiles.get(q) & ~-m)
  const next = { ...d, tiles, ports: { ...d.ports } }
  for (const name of owners)
    if (next.ports[name]) next.ports[name] = { ...next.ports[name], ...at(next.ports[name], k) }
  next.nodes = d.nodes.map((n) => (owners.has(n.id) ? { ...n, ...at(n, k) } : n))
  let after
  try {
    after = relayout(board, s, next, lib)
  } catch {
    throw Error('Something is in the way.')
  }
  const changes = differences(board.wires, after.wires)
  next.wires = after.wires
  return { d: next, board: after, changed: changes.length > 0, changes, keys: [...landing] }
}

function sorted(wires) {
  return Object.fromEntries(
    Object.entries(wires)
      .map(([k, v]) => [k, Array.isArray(v) ? [...v].sort() : v])
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
}
// Every terminal whose connection differs, with the drivers on either side.
export function differences(a, b) {
  const x = sorted(a),
    y = sorted(b),
    names = new Set()
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)]))
    if (JSON.stringify(x[k]) !== JSON.stringify(y[k]))
      for (const name of [k, x[k], y[k]].flat()) if (name) names.add(name)
  return [...names]
}

// Drag distances along one direction, computed lazily and cached for a drag.
// The drag reaches every tile up to the first block. A tile where the
// connections would change is reported with changed set, not as a block.
export function stretcher(s, d, lib, group, board) {
  const base = board ? relayout(board, s, d, lib) : layout(s, d, lib)
  const chains = new Map()
  return function to(i, count) {
    if (!chains.has(i))
      chains.set(i, { states: [{ d, board: base, changed: false, changes: [] }], error: null })
    const chain = chains.get(i)
    while (chain.states.length <= count && !chain.error) {
      try {
        chain.states.push(stretchJump(s, d, lib, base, group, i, chain.states.length))
      } catch (e) {
        chain.error = e.message
      }
    }
    const reached = Math.min(count, chain.states.length - 1)
    return { ...chain.states[reached], reached, error: reached < count ? chain.error : null }
  }
}
