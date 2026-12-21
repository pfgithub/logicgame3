// Replay a recording saved with the record button:
//   node replay.mjs level.relay-recording.json [--moves]
// It prints what happened in order, draws the wire tiles around every edit
// before and after, and redraws each Wire stroke from the recorded pointer
// to check that it gives the same edit as the game did.
import { readFileSync } from 'node:fs'
import { layout, paint, stroke, cut, reach, revive, point } from './grid.mjs'
import { byId } from './levels.mjs'

const [path, ...flags] = process.argv.slice(2)
if (!path) throw Error('Usage: node replay.mjs <recording.json> [--moves]')
const file = JSON.parse(readFileSync(path, 'utf8'))
if (file.format !== 'relay-recording') throw Error('Not a recording: ' + path)
const moves = flags.includes('--moves')
const lib = Object.fromEntries(Object.entries(file.chips || {}).map(([k, c]) => [k, { ...c, design: revive(c.design) }]))
const spec = byId[file.level?.id] || { ins: [], outs: [] }
let d = revive(file.design)

const glyph = (m) => (m === undefined ? '·' : m & 16 ? '┼' : ' ╶╷┌╴─┐┬╵└│├┘┴┤┼'[m & 15])
function draw(tiles, box, marks = new Set()) {
  const rows = []
  for (let y = box.top; y <= box.bottom; y++) {
    let row = String(y).padStart(5) + ' '
    for (let x = box.left; x <= box.right; x++) row += marks.has(x + ',' + y) ? '▓' : glyph(tiles.at(x, y))
    rows.push(row)
  }
  return rows.join('\n')
}
function around(list, pad = 3) {
  const xs = list.map((q) => q[0]),
    ys = list.map((q) => q[1])
  return {
    left: Math.min(...xs) - pad,
    right: Math.max(...xs) + pad,
    top: Math.min(...ys) - pad,
    bottom: Math.max(...ys) + pad,
  }
}
function apply(e) {
  if (e.design) return revive(e.design)
  const tiles = d.tiles.copy()
  for (const [x, y, , m] of e.tiles) m ? tiles.set(x + ',' + y, m) : tiles.delete(x + ',' + y)
  return { ...d, tiles }
}
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

console.log('Recording of', file.level?.title || file.level?.name || 'a level', 'from', file.started)
if (file.note) console.log('Note:', file.note)
let state = { tool: 'select', width: 1, spacing: 1, angle: '|' },
  press = null,
  expect = null,
  shown = ''
for (const e of file.events) {
  const t = String(e.t).padStart(7) + 'ms '
  if (e.e === 'move') {
    if (moves) console.log(t + 'move', e.at.join(', '))
    continue
  }
  if (e.e === 'state') {
    state = e
    console.log(t + 'tool ' + e.tool + ' · width ' + e.width + ' · spacing ' + e.spacing + (e.angle ? ' · brush ' + e.angle : '') + (e.end && e.end !== e.angle ? ' · ending ' + e.end : ''))
  } else if (e.e === 'key') console.log(t + 'key ' + (e.ctrl ? 'Ctrl+' : '') + (e.shift ? 'Shift+' : '') + e.key)
  else if (e.e === 'down') {
    console.log(t + 'press ' + ['left', 'middle', 'right'][e.button] + ' at ' + e.at.join(', '))
    press = (e.button === 0 || e.button === 2) && state.tool === 'wire' ? e : null
  } else if (e.e === 'up') {
    console.log(t + 'release at ' + e.at.join(', '))
    if (press?.button === 2) {
      // Redo the erase from the same pointer positions and settings.
      const f = point(...press.at),
        to = point(...e.at)
      expect = cut(d, reach(f, to, state.width, state.spacing, state.angle, state.end ?? state.angle))
      console.log(`           cut(d, reach(point(${f.x}, ${f.y}), point(${to.x}, ${to.y}), ${state.width}, ${state.spacing}, ${JSON.stringify(state.angle)}, ${JSON.stringify(state.end ?? state.angle)}))`)
    } else if (press) {
      // Redraw the stroke from the same pointer positions and settings.
      const f = point(...press.at),
        to = point(...e.at)
      const args = `stroke(board, point(${f.x}, ${f.y}), point(${to.x}, ${to.y}), ${state.width}, ${state.spacing}, ${JSON.stringify(state.angle)}${state.end && state.end !== state.angle ? ', ' + JSON.stringify(state.end) : ''})`
      try {
        const paths = stroke(layout(spec, d, lib), f, to, state.width, state.spacing, state.angle, state.end ?? state.angle)
        expect = paths.length ? paint(d, layout(spec, d, lib), paths) : null
        console.log('           ' + args + ' → ' + paths.length + ' lanes')
      } catch (err) {
        expect = null
        console.log('           ' + args + ' → refused: ' + err.message + (err.cells ? ' at ' + err.cells.map((q) => q.x + ',' + q.y).join(' ') : ''))
      }
    }
    press = null
  } else if (e.e === 'brush') {
    if (e.cells) console.log(t + 'brush ' + e.cells.map((q) => q.join(',')).join(' '))
  } else if (e.e === 'preview') {
    // Only a preview that reads differently from the last one is printed.
    const text = e.error
      ? 'preview refused: ' + e.error + (e.conflicts ? ' at ' + e.conflicts.map((q) => q.join(',')).join(' ') : '')
      : e.message
        ? 'preview: ' + e.message
        : ''
    if (text && text !== shown) console.log(t + text)
    shown = text
  } else if (e.e === 'notice') console.log(t + 'message: ' + e.msg)
  else if (['commit', 'undo', 'redo'].includes(e.e)) {
    const next = apply(e)
    console.log(t + e.e + ': ' + e.tiles.length + ' wire tiles changed' + (e.design ? ', and parts' : ''))
    if (e.tiles.length) {
      const box = around(e.tiles)
      const before = draw(d.tiles, box).split('\n'),
        after = draw(next.tiles, box).split('\n')
      console.log(before.map((r, i) => r + '   ' + after[i].slice(6)).join('\n'))
    }
    if (e.e === 'commit' && expect) {
      const want = [...expect.tiles.entries()].map(([k, m]) => k + '=' + m),
        got = [...next.tiles.entries()].map(([k, m]) => k + '=' + m)
      console.log('           replayed stroke ' + (same(want, got) ? 'matches' : 'DIFFERS from') + ' the game’s edit')
    }
    expect = null
    d = next
  }
}
