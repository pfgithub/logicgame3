import { expand, key } from './grid.mjs'

// Interleave the elbows in monotone order. Never silently short two lanes
// when the destination spacing differs from the source.
export function bankFan(board, source, end) {
  const across = source[0].x === source[1].x ? 'y' : 'x',
    axis = across === 'y' ? 'x' : 'y'
  const delta = end[axis] - source[0][axis],
    sign = Math.sign(delta)
  const dir = Math.sign(source[1][across] - source[0][across])
  const dest = [...board.cells.values()]
    .filter((v) => v.pin && v[axis] === end[axis] && (v[across] - end[across]) * dir >= 0)
    .sort((a, b) => dir * (a[across] - b[across]))
    .slice(0, source.length)
  if (!delta || dest.length < source.length || key(dest[0]) !== key(end))
    throw Error('Aim at the first pin of a parallel bank.')
  const order = source.map((p, i) => i).filter((i) => source[i][across] !== dest[i][across])
  order.sort((i, j) => {
    const a = (dest[i][across] - source[i][across]) * dir > 0,
      b = (dest[j][across] - source[j][across]) * dir > 0
    return a === b ? (a ? j - i : i - j) : Number(a) - Number(b)
  })
  if (order.length >= Math.abs(delta)) throw Error('Leave more room for the bends.')
  const tracks = new Set()
  return source.map((p, i) => {
    const q = dest[i],
      mid = p[axis] + sign * (Math.floor((Math.abs(delta) - order.length + 1) / 2) + order.indexOf(i))
    const path = expand(
      order.includes(i) ? [p, { ...p, [axis]: mid }, { ...q, [axis]: mid }, q] : [p, q],
    )
    for (const tile of path) {
      const k = key(tile)
      if (tracks.has(k)) throw Error('Lane conflict. Try a wider gap.')
      tracks.add(k)
    }
    return path
  })
}
export function signalGroups(names, read, mode) {
  const buses = new Map()
  for (const name of names) {
    const [, label, index] = name.match(/^(.+?)(\d+)$/) || [null, name, 0]
    if (!buses.has(label)) buses.set(label, [])
    buses.get(label)[+index] = name
  }
  return [...buses].map(([label, pins]) => {
    const bits = pins
      .map((n) => Number(read(n)))
      .reverse()
      .join('')
    const word = BigInt('0b' + bits)
    const n = mode === 'signed' ? BigInt.asIntN(bits.length, word) : word
    return [
      label,
      mode === 'binary' ? bits : mode === 'hex' ? '0x' + word.toString(16).toUpperCase() : String(n),
    ]
  })
}
