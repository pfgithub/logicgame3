// The wire tiles of a design: a mask for each tile, kept in 32×32 chunks of
// bytes. A copy shares every chunk with its original, and whichever is
// written to next copies just that chunk, so copying a design costs nothing
// like its size. Layout compares two designs chunk by chunk and skips the
// chunks they still share.
const chunkOf = (x, y) => ((x >> 5) + 16384) * 32768 + ((y >> 5) + 16384)
const slot = (x, y) => ((x & 31) << 5) | (y & 31)
const parse = (k) => {
  const comma = k.indexOf(',')
  return [+k.slice(0, comma), +k.slice(comma + 1)]
}
export class Tiles {
  // Each chunk is { b, n }: a byte per tile holding its mask plus one, so a
  // tile with no arms is still a tile, and how many tiles it holds.
  constructor(chunks = new Map(), size = 0) {
    this.chunks = chunks
    this.size = size
    // Chunks this copy alone holds and may write in place.
    this.mine = new Set()
  }
  // Tiles from a saved design: a plain object keyed "x,y", or a stored copy.
  static of(x) {
    if (x instanceof Tiles) return x
    if (x?.chunks instanceof Map) return new Tiles(x.chunks, x.size)
    const t = new Tiles()
    for (const k in x || {}) t.set(k, x[k])
    return t
  }
  copy() {
    this.mine = new Set()
    return new Tiles(new Map(this.chunks), this.size)
  }
  at(x, y) {
    const c = this.chunks.get(chunkOf(x, y))
    const v = c ? c.b[slot(x, y)] : 0
    return v ? v - 1 : undefined
  }
  get(k) {
    return this.at(...parse(k))
  }
  has(k) {
    return this.get(k) !== undefined
  }
  own(id) {
    let c = this.chunks.get(id)
    if (c && this.mine.has(id)) return c
    c = c ? { b: c.b.slice(), n: c.n } : { b: new Uint8Array(1024), n: 0 }
    this.chunks.set(id, c)
    this.mine.add(id)
    return c
  }
  setAt(x, y, mask) {
    const c = this.own(chunkOf(x, y)),
      i = slot(x, y)
    if (!c.b[i]) {
      c.n++
      this.size++
    }
    c.b[i] = mask + 1
    return this
  }
  set(k, mask) {
    return this.setAt(...parse(k), mask)
  }
  deleteAt(x, y) {
    if (this.at(x, y) === undefined) return false
    const id = chunkOf(x, y),
      c = this.own(id)
    c.b[slot(x, y)] = 0
    this.size--
    if (!--c.n) {
      this.chunks.delete(id)
      this.mine.delete(id)
    }
    return true
  }
  delete(k) {
    return this.deleteAt(...parse(k))
  }
  // Call f(x, y, mask) for every tile, chunk by chunk.
  each(f) {
    for (const [id, c] of this.chunks) {
      const x0 = (Math.floor(id / 32768) - 16384) * 32,
        y0 = ((id % 32768) - 16384) * 32,
        b = c.b
      for (let i = 0; i < 1024; i++) if (b[i]) f(x0 + (i >> 5), y0 + (i & 31), b[i] - 1)
    }
  }
  // Every tile as [x, y, mask], chunk by chunk.
  *cells() {
    for (const [id, c] of this.chunks) yield* cellsOf(id, c)
  }
  *entries() {
    for (const [x, y, m] of this.cells()) yield [x + ',' + y, m]
  }
  *keys() {
    for (const [x, y] of this.cells()) yield x + ',' + y
  }
  [Symbol.iterator]() {
    return this.entries()
  }
  toJSON() {
    return Object.fromEntries(this.entries())
  }
}
function* cellsOf(id, c) {
  const x0 = (Math.floor(id / 32768) - 16384) * 32,
    y0 = ((id % 32768) - 16384) * 32
  for (let i = 0; i < 1024; i++) if (c.b[i]) yield [x0 + (i >> 5), y0 + (i & 31), c.b[i] - 1]
}
// Tiles whose masks differ between two sets, as [x, y], visiting only the
// chunks the two do not share.
export function* changes(a, b) {
  for (const [id, c] of a.chunks) {
    const d = b.chunks.get(id)
    if (c === d) continue
    if (!d) {
      for (const [x, y] of cellsOf(id, c)) yield [x, y]
      continue
    }
    const x0 = (Math.floor(id / 32768) - 16384) * 32,
      y0 = ((id % 32768) - 16384) * 32
    for (let i = 0; i < 1024; i++) if (c.b[i] !== d.b[i]) yield [x0 + (i >> 5), y0 + (i & 31)]
  }
  for (const [id, d] of b.chunks) if (!a.chunks.has(id)) for (const [x, y] of cellsOf(id, d)) yield [x, y]
}
