import { panelFor, lampLabel } from './panels.mjs'
import { bitAt } from './engine.mjs'

export function timeline(s, { rows, error }, replay, probes = [], position) {
  const $ = (id) => document.getElementById(id)
  const pixels = s.panel ? panelFor(s, ...s.panel) : null
  const outputs = pixels
    ? pixels.cells.map((name, i) => ({
        bit: s.outs.indexOf(name),
        label: lampLabel(pixels.w, pixels.h, i),
      }))
    : s.outs.map((label, bit) => ({ bit, label }))
  const failures = rows.flatMap((r, i) => (r.bad ? [i] : []))
  let at = position ?? failures[0] ?? 0
  const unit = s.step && !s.program ? 'Clock' : 'Case'
  ;(($('trace').innerHTML = `<div class="row"><strong>${s.name}</strong>
 <div id="result" class="${error ? 'failed' : 'passed'}"></div><span class="spacer"></span>${/loop/i.test(error || '') ? '<button id="faultLink">Focus loop</button>' : ''}<button id="closeTrace" title="Close timeline">✕</button></div>
 <div class="traceNav">
 <button id="before">‹</button><strong id="position"></strong><button id="after">›</button>
 <input id="seek" aria-label="Select test" type="range" min="0" max="${rows.length - 1}">
 <button id="lastError">‹ Failure</button><button id="nextError">Failure ›</button>

 </div><div id="overview"></div><p id="numbers"></p>
 <div id="sampleLamps"></div><div class="signals"><div id="waves"></div></div>
 <small>${s.step ? 'Samples immediately before the clock edge. ' : s.program ? 'Each case starts from the saved memory with one tick of Run low, then types its keys while Wait shows. ' : ''}Select a column to inspect it. Red marks a mismatch. A dash means no reading.</small>`),
    ($('result').textContent = error || 'All ' + rows.length + ' samples match.'))
  $('overview').innerHTML = rows.map((r) => '<i class="' + (r.bad ? 'wrong' : '') + '"></i>').join('')
  $('overview').onclick = (e) => go(Math.floor((rows.length * e.offsetX) / e.currentTarget.clientWidth))
  $('before').onclick = () => go(at - 1)
  $('after').onclick = () => go(at + 1)
  $('lastError').onclick = () => go(failures.findLast((i) => i < at) ?? failures.at(-1))
  $('nextError').onclick = () => go(failures.find((i) => i > at) ?? failures[0])
  $('nextError').disabled = $('lastError').disabled = !failures.length
  $('seek').oninput = (e) => go(+e.target.value)

  $('waves').onclick = (e) => {
    if (e.target.dataset.i) go(+e.target.dataset.i)
  }
  const val = (x) => (x === undefined ? '—' : String(x))
  function go(index) {
    at = Math.max(0, Math.min(index, rows.length - 1))
    $('seek').value = at
    $('position').textContent = unit + ' ' + at + ' / ' + (rows.length - 1)
    const sample = rows[at]
    replay(rows, at)
    // A program case compares text, not bits.
    if (s.program) {
      const show = (t) => (t === undefined ? '—' : JSON.stringify(t))
      $('numbers').textContent =
        'Keys ' + show(sample.keys) + '   ·   Expected ' + show(sample.want) + '   ·   Printed ' + show(sample.got) + (sample.ticks ? '   ·   ' + sample.ticks + ' ticks' : '')
      $('waves').innerHTML = ''
      return
    }
    $('numbers').textContent =
      'Input ' + sample.bits + '   ·   Expected ' + val(sample.want) + '   ·   Actual ' + val(sample.got)
    if (pixels) {
      $('sampleLamps').innerHTML = [
        ['Expected', sample.want],
        ['Actual', sample.got],
      ]
        .map(
          ([title, word]) =>
            '<div>' +
            title +
            '</div>' +
            (word === undefined
              ? '—'
              : '<div class="lights" style="--cols:' +
                pixels.w +
                '">' +
                outputs
                  .map(
                    ({ bit, label }) =>
                      '<i title="' + label + '" class="' + (bitAt(word, bit) ? 'on' : '') + '"></i>',
                  )
                  .join('') +
                '</div>'),
        )
        .join('')
    }
    const count = Math.max(5, Math.floor(($('waves').clientWidth - 150) / 32))
    const start = Math.max(0, Math.min(rows.length - count, at - Math.floor(count / 2)))
    const visible = rows.slice(start, start + count)
    function line(label, field, bit) {
      return (
        '<div class="wave ' +
        (field || 'axis') +
        '"><b>' +
        label +
        '</b>' +
        visible
          .map((r, j) => {
            const i = start + j
            const value =
              field === 'probe'
                ? (r.probes?.[bit] ?? '—')
                : field
                  ? r[field] === undefined
                    ? '—'
                    : bitAt(r[field], bit)
                  : i
            const wrong =
              r.bad &&
              (!field ||
                (field === 'got' &&
                  (r.want === undefined || r.got === undefined || bitAt(r.want, bit) !== value)))
            return (
              '<span data-i="' +
              i +
              '" class="' +
              (at === i ? 'focus ' : '') +
              (wrong ? 'wrong ' : '') +
              (field && value === 1 ? 'high' : '') +
              '">' +
              value +
              '</span>'
            )
          })
          .join('') +
        '</div>'
      )
    }
    $('waves').innerHTML =
      line(unit) +
      s.ins.map((k, i) => line(k + ' · in', 'bits', i)).join('') +
      probes
        .map((p, i) =>
          line(
            '<button data-probe="' + i + '" title="Remove probe">× ' + p.label + '</button>',
            'probe',
            i,
          ),
        )
        .join('') +
      outputs
        .map(
          ({ label, bit }) =>
            line(label + ' · expected', 'want', bit) + line(label + ' · actual', 'got', bit),
        )
        .join('')
  }
  go(at)
  if (failures.length) {
    const bad = $('waves').querySelector('.got .wrong')
    if (bad)
      $('waves').parentElement.scrollTop = Math.max(
        0,
        bad.parentElement.offsetTop - $('waves').offsetTop - 90,
      )
  }
}
