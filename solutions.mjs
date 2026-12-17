// The save: each level keeps any number of solutions you can edit. Every
// time one passes, a read-only copy of it is kept with its stats. The parts
// sidebar holds only chips you put there, each a frozen copy of a design.
import { compile, verify } from './engine.mjs'
import { copyDesign, footprint, layout, tally, revive, initial } from './grid.mjs'

export const fresh = () => ({
  level: 0,
  serial: 0,
  // level name → [{ id, name, design }]
  solutions: {},
  // level name → id of the solution open in the workbench
  open: {},
  // id → { id, level, solution, name, time, stats }: passing copies. Each
  // has a chip of the same id in lib.
  copies: {},
  // id → chip: { ins, outs, name, design, table, delay, shape, label, untested }
  lib: {},
  sidebar: [],
  favorites: [],
  recent: [],
  keys: {},
})

// A level is solved once any of its solutions has passed.
export const wins = (db) => Object.fromEntries(Object.values(db.copies).map((c) => [c.level, true]))
export const copiesOf = (db, level) =>
  Object.values(db.copies)
    .filter((c) => c.level === level)
    .sort((a, b) => b.time - a.time)

const id = (db) => 'c' + ++db.serial
// A sandbox design names its own pins; every other level has fixed ones.
export const specOf = (l, design) => (l.sandbox ? { ...l, ins: design.pins.ins, outs: design.pins.outs } : l)
export function starting(l, starter = false) {
  const d = initial(l, starter)
  if (l.sandbox) d.pins = { ins: l.ins, outs: l.outs }
  return d
}
export function addSolution(db, level, design, name) {
  const list = (db.solutions[level] ??= [])
  let n = list.length + 1
  while (list.some((x) => x.name === 'Solution ' + n)) n++
  const solution = { id: id(db), name: name ?? 'Solution ' + n, design }
  list.push(solution)
  db.open[level] = solution.id
  return solution
}
// The solution open for a level, starting one if there is none.
export function openSolution(db, s, starter) {
  const list = db.solutions[s.name] ?? []
  return list.find((x) => x.id === db.open[s.name]) ?? list[0] ?? addSolution(db, s.name, starting(s, starter))
}
export function removeSolution(db, level, sid) {
  db.solutions[level] = db.solutions[level].filter((x) => x.id !== sid)
  if (db.open[level] === sid) delete db.open[level]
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
      design,
      delay: vm.depth,
      table:
        !vm.state && !vm.missing.length && s.ins.length <= 10 && s.outs.length <= 32
          ? Array.from({ length: 2 ** s.ins.length }, (_, i) => vm.run(i))
          : null,
    }
  }
  return { ...c, source: s.index, shape: footprint(s, design, lib), untested }
}
// A passing solution keeps a read-only copy with its stats.
export function recordPass(db, s, solution, report) {
  const cid = id(db)
  db.lib[cid] = chipOf(s, solution.design, db.lib, false, report)
  db.copies[cid] = {
    id: cid,
    level: s.name,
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
  const match = copiesOf(db, s.name).find((c) => c.solution === solution.id && same(db.lib[c.id].design, solution.design))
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
// Whether a solution as it is now matches one of its passing copies.
export const passing = (db, level, solution) =>
  copiesOf(db, level).some((c) => c.solution === solution.id && same(db.lib[c.id].design, solution.design))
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

// One-off conversion of a workbench-v4 save, which had one draft per level,
// one winning chip per level and custom chips saved without passing.
export function convertV4(old, levels) {
  const db = fresh()
  for (const k of ['level', 'serial', 'favorites', 'recent', 'keys', 'light', 'collapsed', 'noMini'])
    if (old[k] !== undefined) db[k] = old[k]
  db.lib = old.lib
  for (const c of Object.values(db.lib)) {
    if (c.design) c.design = revive(c.design)
    delete c.depth
  }
  // Delays are measured inner chips first, so each folded chip has one.
  const order = []
  const visit = (cid) => {
    const c = db.lib[cid]
    if (!c || order.includes(cid)) return
    for (const n of c.design?.nodes ?? []) visit(n.type)
    order.push(cid)
  }
  for (const cid of Object.keys(db.lib)) visit(cid)
  for (const cid of order) {
    const c = db.lib[cid]
    if (!c.design) continue
    c.delay = compile(c, c.design, db.lib, false).depth
  }
  for (const [i, draft] of Object.entries(old.drafts ?? {})) {
    const s = levels[i]
    if (!s) continue
    addSolution(db, s.name, revive(draft))
  }
  for (const [name, cid] of Object.entries(old.wins ?? {})) {
    const c = db.lib[cid],
      s = levels.find((l) => l.name === name)
    // Program levels had no design: the computer is now wired by hand.
    if (!c?.design || !s || s.program) continue
    const solution = addSolution(db, name, copyDesign(c.design), 'Passed')
    db.copies[cid] = {
      id: cid,
      level: name,
      solution: solution.id,
      name: solution.name,
      time: 0,
      stats: measure(s, c.design, db.lib, {}),
    }
    c.untested = false
    db.sidebar.push(cid)
  }
  // Each level opens the draft it had.
  for (const [i] of Object.entries(old.drafts ?? {})) {
    const s = levels[i]
    if (s) db.open[s.name] = db.solutions[s.name][0].id
  }
  for (const [name, cid] of Object.entries(old.extra ?? {})) {
    if (!db.lib[cid]) continue
    db.lib[cid].untested = true
    db.lib[cid].label = name
    db.sidebar.push(cid)
  }
  return db
}
