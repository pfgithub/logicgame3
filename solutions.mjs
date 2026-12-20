// The save: each level keeps any number of solutions you can edit. Every
// time one passes, a read-only copy of it is kept with its stats. The parts
// sidebar holds only chips you put there, each a frozen copy of a design.
//
// Levels are named only by their permanent ids, so the course can grow,
// move and lose levels without touching saves. A pass records a signature
// of what its level asked for, and counts only while the level still asks
// the same. Work under the id of a level that is gone stays in the save.
import { compile, verify, vectors } from './engine.mjs'
import { copyDesign, footprint, layout, tally, revive, initial, key, point } from './grid.mjs'
import { byId } from './levels.mjs'

export const format = 1
export const fresh = () => ({
  format,
  // id of the level open in the workbench
  at: 'or',
  serial: 0,
  // level id → [{ id, name, design, pins }]
  solutions: {},
  // level id → id of the solution open in the workbench
  open: {},
  // id → { id, level, signature, solution, name, time, stats }: passing
  // copies. Each has a chip of the same id in lib.
  copies: {},
  // id → chip: { ins, outs, name, design, table, delay, shape, label, untested, source }
  lib: {},
  sidebar: [],
  favorites: [],
  recent: [],
  keys: {},
})

// What a level asks for, as a short hash: its pins and the outputs it
// expects for each test.
const signatures = new Map()
export function signature(l) {
  if (signatures.has(l)) return signatures.get(l)
  let h = 0x811c9dc5
  const add = (t) => {
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619)
  }
  add(l.ins.join() + '|' + l.outs.join() + '|')
  if (l.program) for (const c of l.program.cases) add((c.keys ?? '') + '>' + c.text + '|')
  else if (l.step) {
    let st = 0
    for (const x of vectors(l)) {
      add(String(l.view ? l.view(st, x) : st) + ',')
      st = l.step(st, x)
    }
  } else for (const x of vectors(l)) add(String(l.fn(x)) + ',')
  const sig = (h >>> 0).toString(36)
  signatures.set(l, sig)
  return sig
}
// The levels solved: those with a pass of what they ask for now. The
// course is the levels by id, as the game has them unless given.
export function wins(db, course = byId) {
  const won = {}
  for (const c of Object.values(db.copies)) {
    const l = course[c.level]
    if (l && !won[l.id] && c.signature === signature(l)) won[l.id] = true
  }
  return won
}
export const copiesOf = (db, level) =>
  Object.values(db.copies)
    .filter((c) => c.level === level)
    .sort((a, b) => b.time - a.time)
// Ids in the save that name no level of the course.
export const retired = (db, course = byId) =>
  [...new Set([...Object.keys(db.solutions), ...Object.values(db.copies).map((c) => c.level)])].filter(
    (k) => !course[k],
  )

const id = (db) => 'c' + ++db.serial
// A sandbox design names its own pins; every other level has fixed ones.
export const specOf = (l, design) => (l.sandbox ? { ...l, ins: design.pins.ins, outs: design.pins.outs } : l)
export function starting(l) {
  const d = initial(l)
  if (l.sandbox) d.pins = { ins: l.ins, outs: l.outs }
  return d
}
export function addSolution(db, l, design, name) {
  const list = (db.solutions[l.id] ??= [])
  let n = list.length + 1
  while (list.some((x) => x.name === 'Solution ' + n)) n++
  const solution = { id: id(db), name: name ?? 'Solution ' + n, design, pins: { ins: l.ins, outs: l.outs } }
  list.push(solution)
  db.open[l.id] = solution.id
  return solution
}
// The solution open for a level, starting one if there is none, on the
// level's pins as they are now.
export function openSolution(db, l, lib = db.lib) {
  const list = db.solutions[l.id] ?? []
  const x = list.find((y) => y.id === db.open[l.id]) ?? list[0] ?? addSolution(db, l, starting(l))
  if (!l.sandbox) {
    x.design = fitPins(l, x.design, lib)
    x.pins = { ins: l.ins, outs: l.outs }
  }
  return x
}
export function removeSolution(db, level, sid) {
  db.solutions[level] = db.solutions[level].filter((x) => x.id !== sid)
  if (db.open[level] === sid) delete db.open[level]
}
// A design on the level's pins: pins the level no longer has are removed,
// leaving any wire that went into one with an open end, and new pins go
// where the level puts them, or on the nearest free tile.
export function fitPins(l, d, lib) {
  const want = [...l.ins, ...l.outs]
  const have = Object.keys(d.ports)
  if (want.length === have.length && want.every((k) => k in d.ports)) return d
  const ports = Object.fromEntries(have.filter((k) => want.includes(k)).map((k) => [k, d.ports[k]]))
  const next = { ...d, ports }
  let taken
  try {
    taken = new Set(layout({ ...l, ins: [], outs: [] }, { ...next, ports: {} }, lib).cells.keys())
  } catch {
    taken = new Set()
  }
  for (const p of Object.values(ports)) taken.add(key(p))
  const start = initial(l).ports
  for (const k of want) {
    if (ports[k]) continue
    const p = free(start[k], taken)
    ports[k] = { ...start[k], x: p.x, y: p.y }
    taken.add(key(p))
  }
  return next
}
function free(p, taken) {
  for (let r = 0; ; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
        const q = point(p.x + dx, p.y + dy)
        if (!taken.has(key(q))) return q
      }
}

// Area is the bounding box. Delay is the longest chain of gates. Gates
// counts NOTs inside every chip. Program levels add their clock cycles.
export function measure(s, d, lib, report) {
  const shape = footprint(s, d, lib)
  const stats = {
    area: shape.w * shape.h,
    w: shape.w,
    h: shape.h,
    delay: compile(s, d, lib).depth,
    gates: tally(layout(s, d, lib)).gates,
  }
  if (report.cycles !== undefined) Object.assign(stats, { cycles: report.cycles, slowest: report.slowest })
  return stats
}
export const describe = (st) =>
  st.w + ' × ' + st.h +
  ' area · delay ' + st.delay +
  ' · ' + st.gates + ' gates' +
  (st.cycles !== undefined ? ' · ' + st.cycles + ' cycles, slowest ' + st.slowest : '')
// A chip that can be placed: a frozen copy of the design. A design with no
// storage and at most ten inputs runs as a lookup table, tested or not.
function chipOf(s, d, lib, untested, report) {
  const design = copyDesign(d)
  let c
  if (report && !s.program) c = verify(s, design, lib, report)
  else {
    const vm = compile(s, design, lib, false)
    c = {
      ins: s.ins,
      outs: s.outs,
      name: s.name,
      panel: s.panel,
      groupWidth: s.groupWidth,
      groupHeight: s.groupHeight,
      design,
      delay: vm.depth,
      table:
        !vm.state && !vm.missing.length && s.ins.length <= 10 && s.outs.length <= 32
          ? Array.from({ length: 2 ** s.ins.length }, (_, i) => vm.run(i))
          : null,
    }
  }
  return { ...c, source: s.id, shape: footprint(s, design, lib), untested }
}
// A passing solution keeps a read-only copy with its stats.
export function recordPass(db, s, solution, report) {
  const cid = id(db)
  db.lib[cid] = chipOf(s, solution.design, db.lib, false, report)
  db.copies[cid] = {
    id: cid,
    level: s.id,
    signature: signature(s),
    solution: solution.id,
    name: solution.name,
    time: Date.now(),
    stats: measure(s, solution.design, db.lib, report),
  }
  return db.copies[cid]
}
// Put a passing copy in the sidebar as it is.
export function shelveCopy(db, cid) {
  if (!db.sidebar.includes(cid)) db.sidebar.push(cid)
  return cid
}
// Put a solution in the sidebar as it is now: its passing copy if it
// matches one, or else a frozen copy marked untested.
export function shelveSolution(db, l, solution) {
  // A sandbox chip takes the design's name and pins.
  const s = l.sandbox ? { ...specOf(l, solution.design), name: solution.name } : l
  const match = copiesOf(db, l.id).find((c) => c.solution === solution.id && same(db.lib[c.id].design, solution.design))
  if (match) return shelveCopy(db, match.id)
  const cid = id(db)
  db.lib[cid] = {
    ...chipOf(s, solution.design, db.lib, true),
    label: l.sandbox ? solution.name : s.name + ' · ' + solution.name,
  }
  db.sidebar.push(cid)
  return cid
}
export const label = (db, cid) => {
  const c = db.lib[cid],
    copy = db.copies[cid]
  return c.label ?? (copy ? c.name + ' · ' + copy.name : c.name)
}
// Whether a solution as it is now matches one of its passing copies, of
// the level as it is now.
export const passing = (db, level, solution, course = byId) =>
  copiesOf(db, level).some(
    (c) =>
      course[level] &&
      c.signature === signature(course[level]) &&
      c.solution === solution.id &&
      same(db.lib[c.id].design, solution.design),
  )
// Wires are worked out from the rest, so they are left out.
const same = (a, b) =>
  JSON.stringify({ ...a, tiles: a.tiles.toJSON(), wires: undefined }) ===
  JSON.stringify({ ...b, tiles: b.tiles.toJSON(), wires: undefined })

// Saved designs keep their tiles as plain data until they are used.
export function reviveDb(db) {
  for (const list of Object.values(db.solutions)) for (const x of list) x.design = revive(x.design)
  for (const c of Object.values(db.lib)) if (c.design) c.design = revive(c.design)
  return db
}

