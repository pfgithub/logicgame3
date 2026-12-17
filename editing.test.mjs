import test from 'node:test'
import assert from 'node:assert/strict'
import { bankFan, signalGroups } from './editing.mjs'
import { empty, point, layout, paint } from './grid.mjs'

test('explicit bank gesture fans eight lanes to a different pitch in either orientation', () => {
  for (const reverse of [false, true])
    for (const horizontal of [false, true]) {
      const spec = { ins: [], outs: [] },
        d = empty(),
        source = []
      const at = (x, y) => (horizontal ? point(y, x) : point(x, y))
      for (let i = 0; i < 8; i++) {
        const a = 'A' + i,
          q = 'Q' + i
        spec.ins.push(a)
        spec.outs.push(q)
        source.push((d.ports[a] = at(0, reverse ? 3 * i : i)))
        d.ports[q] = at(12, reverse ? i : 3 * i)
      }
      const board = layout(spec, d, {})
      const paths = bankFan(board, source, d.ports.Q0)
      const next = paint(d, board, paths)
      const { wires } = layout(spec, next, {})
      for (let i = 0; i < 8; i++) assert.equal(wires['Q' + i], 'A' + i)
      assert.throws(() => bankFan(board, source, d.ports.Q1), /parallel bank/)
    }
})
test('display pins as signed or unsigned buses without truncating large words', () => {
  const names = Array.from({ length: 65 }, (_, i) => 'Q' + i)
  const read = (n) => n === 'Q64' || n === 'Q0'
  assert.deepEqual(signalGroups(names, read, 'hex'), [['Q', '0x10000000000000001']])
  assert.deepEqual(signalGroups(names, read, 'signed'), [['Q', '-18446744073709551615']])
  assert.deepEqual(
    signalGroups(['En', 'B0', 'B1'], (x) => x !== 'B0', 'binary'),
    [
      ['En', '1'],
      ['B', '10'],
    ],
  )
})
