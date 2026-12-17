import test from 'node:test'
import assert from 'node:assert/strict'
import { signalGroups } from './editing.mjs'
import { empty, point, layout, paint } from './grid.mjs'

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
