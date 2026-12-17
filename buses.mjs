// A level's pins grouped into the ports placed on the board. A run of pins
// named with the same word and the numbers 0, 1, 2… becomes one bus port of
// that word, carrying the pins as its bits with bit 0 first. Lamps on a
// display stay single, since each has its own place on the panel.
const made = new WeakMap()
export function portsOf(spec) {
  let ports = made.get(spec)
  if (ports) return ports
  const names = new Set([...spec.ins, ...spec.outs])
  ports = []
  for (const [list, source] of [
    [spec.ins, true],
    [spec.outs, false],
  ]) {
    const single = !source && spec.panel
    for (let i = 0; i < list.length; ) {
      const m = !single && /^(.*\D)0$/.exec(list[i])
      let n = 1
      if (m) while (i + n < list.length && list[i + n] === m[1] + n) n++
      if (n > 1 && !names.has(m[1]) && !ports.some((p) => p.name === m[1])) {
        ports.push({ name: m[1], bits: list.slice(i, i + n), source })
        i += n
      } else ports.push({ name: list[i], bits: [list[i]], source }), i++
    }
  }
  made.set(spec, ports)
  return ports
}
// The port a pin belongs to, and its bit there.
export function portOfPin(spec, pin) {
  for (const p of portsOf(spec)) {
    const i = p.bits.indexOf(pin)
    if (i >= 0) return { port: p, bit: i }
  }
  return null
}
// Read the value on a list of bit signals as a number.
export function wordOf(read, bits) {
  if (bits.length > 32) {
    let x = 0n
    for (let i = bits.length - 1; i >= 0; i--) x = (x << 1n) | BigInt(read(bits[i]) ? 1 : 0)
    return x
  }
  let x = 0
  for (let i = 0; i < bits.length; i++) if (read(bits[i])) x += 2 ** i
  return x
}
// A tap's bits as written on the board: [5] or [8:15].
export const rangeLabel = (lo, hi) => (lo === hi ? lo + '' : lo + ':' + hi)
