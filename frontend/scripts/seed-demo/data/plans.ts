// Daily plans: today's is partly ticked, and the last three training days of the current
// split keep theirs so History has planned-vs-done lines. Ticked sets are ordinary logged
// sets linked by planned_set_id, so this links (and, for today, adds) rows in `t`.
import { rid, TODAY, ymd, atTime } from '../util.ts'
import { entry, type Built } from './routine.ts'

type Row = Record<string, unknown>

export function buildPlans(t: Built): { items: Row[]; sets: Row[] } {
  const items: Row[] = []; const sets: Row[] = []
  const cycle = t.cycles.find((c) => c.active)!
  const inCycle = t.entries.filter((e) => e.cycle_id === cycle.id)
  const setsOf = (e: Row) => t.sets.filter((s) => s.entry_id === e.id)
  const order = (list: Row[]) => [...list].sort((a, b) => Number(a.sort_order) - Number(b.sort_order))

  const addItem = (date: string, exerciseId: unknown, label: unknown, i: number, targets: Row[]): Row[] => {
    const itemId = rid()
    items.push({ id: itemId, date, exercise_id: exerciseId, sort_order: i + 1, cycle_id: cycle.id, cycle_day_label: label, source: 'manual', ai_proposal_id: null })
    const rows = targets.map((s, n) => ({
      id: rid(), plan_item_id: itemId, set_index: n + 1, set_type: s.set_type, weight: s.weight, reps: s.reps,
      duration_sec: s.duration_sec, per_side: s.per_side, sub_sets: s.sub_sets,
    }))
    sets.push(...rows)
    return rows
  }

  // Past days: everything logged was planned; two exercises had one more set planned than done.
  const dates = [...new Set(inCycle.map((e) => String(e.date)))].sort().slice(-3)
  for (const date of dates) {
    order(inCycle.filter((e) => e.date === date)).forEach((e, i) => {
      const done = setsOf(e)
      const missed = i === 1 || i === 3
      const planned = addItem(date, e.exercise_id, e.cycle_day_label, i, missed ? [...done, done[done.length - 1]] : done)
      done.forEach((s, n) => { s.planned_set_id = planned[n].id })
    })
  }

  // Today: the open round's next day, first exercise finished and the second under way.
  const round = t.rounds.find((r) => r.cycle_id === cycle.id && r.ended_on === null)
  if (!round) return { items, sets }
  const completed = round.completed_labels as string[]
  const day = (cycle.days as { label: string; exercise_ids: string[] }[]).find((d) => !completed.includes(d.label))
  if (!day) return { items, sets }
  const today = ymd(TODAY)
  day.exercise_ids.forEach((exId, i) => {
    const last = order(inCycle.filter((e) => e.exercise_id === exId)).at(-1)
    if (!last) return
    const planned = addItem(today, exId, day.label, i, setsOf(last))
    const ticked = i === 0 ? planned : i === 1 ? planned.slice(0, 1) : []
    if (ticked.length === 0) return
    const eid = rid()
    t.entries.push(entry(eid, today, exId, String(cycle.id), String(round.id), day.label, atTime(TODAY, 8, i * 10), false, null))
    t.assignments.push({ id: rid(), entry_id: eid, cycle_id: cycle.id, cycle_round_id: round.id, cycle_day_label: day.label })
    ticked.forEach(({ plan_item_id: _item, id, ...s }) => t.sets.push({ ...s, id: rid(), entry_id: eid, planned_set_id: id, distance: null, calories: null, bpm: null }))
  })
  completed.push(day.label)
  return { items, sets }
}
