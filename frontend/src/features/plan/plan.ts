// Pure logic for the daily plan: which rows are done / current / still planned, how a
// target reads, and planned-vs-actual. Writes live in db/plans.ts.
import type { ExerciseSet, MeasureType, PlanItem, PlannedSet } from '../../supabase/types'
import { formatDuration } from '../log/util'

export type PlanTarget = Pick<PlannedSet, 'set_type' | 'weight' | 'reps' | 'duration_sec' | 'per_side' | 'sub_sets'>
export interface PlanView { item: PlanItem; sets: PlannedSet[] }
export type RowState = 'planned' | 'current' | 'done'

export const emptyTarget = (): PlanTarget => ({ set_type: 'normal', weight: null, reps: null, duration_sec: null, per_side: false, sub_sets: [] })

/** Live items in plan order, one per exercise. Two devices can each plan the same
 *  exercise offline; both rows sync, and every device picks the same one to show —
 *  the one with ticked sets (`ticked` item ids) if there is one. */
export function visibleItems(items: PlanItem[], ticked: ReadonlySet<string> = new Set()): PlanItem[] {
  const seen = new Set<string>()
  const order = (a: PlanItem, b: PlanItem) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1)
  return items
    .filter((i) => !i.deleted)
    .sort((a, b) => Number(ticked.has(b.id)) - Number(ticked.has(a.id)) || order(a, b))
    .filter((i) => !seen.has(i.exercise_id) && !!seen.add(i.exercise_id))
    .sort(order)
}

/** Default targets: the last session's sets, or one blank set without history. */
export function targetsFromLast(sets: ExerciseSet[]): PlanTarget[] {
  if (sets.length === 0) return [emptyTarget()]
  return sets.map((s) => ({
    set_type: s.set_type, weight: s.weight, reps: s.reps, duration_sec: s.duration_sec,
    per_side: s.per_side, sub_sets: s.sub_sets ?? [],
  }))
}

export function hasValues(t: Pick<PlanTarget, 'weight' | 'reps' | 'duration_sec'>): boolean {
  return t.weight != null || t.reps != null || t.duration_sec != null
}

export function rowStates(planned: PlannedSet[], logged: ExerciseSet[]): RowState[] {
  const ticked = new Set(logged.filter((s) => !s.deleted && s.planned_set_id).map((s) => s.planned_set_id))
  const current = planned.find((p) => !ticked.has(p.id))
  return planned.map((p) => (ticked.has(p.id) ? 'done' : p === current ? 'current' : 'planned'))
}

export function itemProgress(plannedCount: number, loggedCount: number): { done: number; total: number; state: 'todo' | 'doing' | 'done' } {
  const state = loggedCount === 0 ? 'todo' : loggedCount < plannedCount ? 'doing' : 'done'
  return { done: loggedCount, total: plannedCount, state }
}

/** `3×8 @80` when every set is the same, else `8@80 · 6@85`. */
export function formatTarget(targets: PlanTarget[], mt: MeasureType, hm = false): string {
  const list = targets.filter(hasValues)
  if (list.length === 0) return ''
  const amount = (t: PlanTarget) => (mt === 'duration' ? (t.duration_sec != null ? formatDuration(t.duration_sec, hm) : '?') : String(t.reps ?? '?'))
  const load = (t: PlanTarget) => (mt === 'weight_reps' && t.weight != null ? `@${t.weight}` : '')
  const one = (t: PlanTarget) => amount(t) + load(t)
  if (list.every((t) => one(t) === one(list[0]))) {
    return `${list.length}×${amount(list[0])}${load(list[0]) ? ` ${load(list[0])}` : ''}`
  }
  return list.map(one).join(' · ')
}

export function planVsActual(plan: PlanView[], logged: ExerciseSet[]): { planned: number; done: number } {
  const ids = new Set(plan.flatMap((p) => p.sets.map((s) => s.id)))
  const done = new Set(logged.filter((s) => !s.deleted && s.planned_set_id && ids.has(s.planned_set_id)).map((s) => s.planned_set_id))
  return { planned: ids.size, done: done.size }
}

export interface PlanDay { cycleId: string; label: string; exerciseIds: string[] }

/** Exercises of the selected cycle day to offer. Once that day has been stored it is the
 *  user's own list: offering its defaults again would bring back what they removed. */
export function suggestedIds(items: PlanItem[], day: PlanDay | null): string[] {
  if (!day || items.some((i) => i.cycle_id === day.cycleId && i.cycle_day_label === day.label)) return []
  const planned = new Set(items.map((i) => i.exercise_id))
  return [...new Set(day.exerciseIds)].filter((id) => !planned.has(id))
}

/** Each row's numbers as they stand: what was logged once ticked, else what is planned. */
export function withLogged(planned: PlannedSet[], logged: ExerciseSet[]): PlanTarget[] {
  return planned.map((p) => {
    const s = logged.find((l) => !l.deleted && l.planned_set_id === p.id)
    return s ? targetsFromLast([s])[0] : p
  })
}
