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
