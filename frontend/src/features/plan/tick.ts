// Ticking a planned set logs it. The first tick of an exercise creates its workout
// entry through the same steps as the Save button (round → entry → cycle day); later
// ticks append to that entry.
import {
  addPlanItems, appendSet, createEntryWithSets, db, ensureCycleRound, getCycleRounds, getEntries, getPlan,
  getSetsByEntryIds, patchEntry, patchPlannedSet, recordCycleDay, removeSet, withUndo, type NewSetInput, type PlanSeed,
} from '../../db'
import type { ExerciseSet, InjuryModified, PlannedSet, TrainingCycle, WorkoutEntry } from '../../supabase/types'
import type { ParsedNote } from '../../translation'
import { nextRoundIndex, targetRoundFor } from '../cycle/rounds'
import { hasValues, type PlanView } from './plan'

export const PLAN_TABLES = ['workout_entries', 'sets', 'cycle_rounds', 'entry_cycle_assignments', 'plan_items', 'planned_sets']

export interface TickRow {
  date: string
  exerciseId: string
  row: string | number // planned set id, or its position while the item is only a suggestion
  seeds: PlanSeed[]    // the day's suggestions; stored together with the first tick
  matches?: (stored: PlannedSet) => boolean // false = not the numbers the user is looking at
}
export interface TickContext {
  cycle: TrainingCycle | null
  dayLabel: string
  note_raw: string
  parsed: ParsedNote
  injury_modified: InjuryModified | null
  injury_id: string | null
}
export type TickResult =
  | { status: 'saved'; undo: () => Promise<void> }
  | { status: 'declined' | 'already' | 'empty' | 'changed'; undo?: undefined }

// One write at a time: a double tap, or two rows ticked quickly, must see each other's
// result instead of both creating an entry.
let queue: Promise<unknown> = Promise.resolve()
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn)
  queue = run.catch(() => {})
  return run
}

async function entriesFor(date: string, exerciseId: string): Promise<WorkoutEntry[]> {
  return (await getEntries()).filter((e) => e.date === date && e.exercise_id === exerciseId)
}

/** Every set logged for an exercise on a date, ticked or saved the old way. */
export async function getLoggedSets(date: string, exerciseId: string): Promise<ExerciseSet[]> {
  const entries = await entriesFor(date, exerciseId)
  return Object.values(await getSetsByEntryIds(entries.map((e) => e.id))).flat()
}

/** The entry an item's ticks went into, if it has any. */
export async function findPlanEntry(date: string, exerciseId: string): Promise<{ entry: WorkoutEntry; sets: ExerciseSet[] } | null> {
  const item = (await getPlan(date)).find((p) => p.item.exercise_id === exerciseId)
  if (!item) return null
  const ids = new Set(item.sets.map((s) => s.id))
  const entries = await entriesFor(date, exerciseId)
  const sets = await getSetsByEntryIds(entries.map((e) => e.id))
  for (const entry of entries) {
    if ((sets[entry.id] ?? []).some((s) => s.planned_set_id && ids.has(s.planned_set_id))) return { entry, sets: sets[entry.id] }
  }
  return null
}

/** The exercise's stored plan item. If it isn't stored, its whole day is stored first. */
async function ensureItem(ref: { date: string; exerciseId: string; seeds: PlanSeed[] }): Promise<PlanView | undefined> {
  const find = async () => (await getPlan(ref.date)).find((p) => p.item.exercise_id === ref.exerciseId)
  const stored = await find()
  if (stored) return stored
  await addPlanItems(ref.date, ref.seeds)
  return find()
}

function toInput(p: Pick<PlannedSet, 'set_type' | 'weight' | 'reps' | 'duration_sec' | 'per_side' | 'sub_sets'>, note: ParsedNote): NewSetInput {
  return {
    set_type: p.set_type === 'normal' && note.warmup ? 'warmup' : p.set_type,
    weight: p.weight, reps: p.reps, duration_sec: p.duration_sec,
    per_side: p.per_side || (note.perSide && p.duration_sec == null),
    sub_sets: p.sub_sets,
  }
}

export function tickSet(ref: TickRow, ctx: TickContext, confirmNewRound: (index: number) => boolean): Promise<TickResult> {
  return enqueue(async (): Promise<TickResult> => {
    const stored = (await getPlan(ref.date)).find((p) => p.item.exercise_id === ref.exerciseId)
    const at = <T extends object>(rows: T[]) => (typeof ref.row === 'number' ? rows[ref.row] : rows.find((r) => 'id' in r && r.id === ref.row))
    const target = stored ? at(stored.sets) : at(ref.seeds.find((s) => s.exercise_id === ref.exerciseId)?.targets ?? [])
    if (stored && (!target || !(ref.matches?.(target as PlannedSet) ?? true))) return { status: 'changed' }
    if (!target || !hasValues(target)) return { status: 'empty' }

    const existing = await findPlanEntry(ref.date, ref.exerciseId)
    if ('id' in target && existing?.sets.some((s) => s.planned_set_id === target.id)) return { status: 'already' }

    const cycle = ctx.cycle && ctx.dayLabel ? ctx.cycle : null
    if (!existing && cycle) {
      const rounds = await getCycleRounds(cycle.id)
      if (!targetRoundFor(cycle, rounds, ref.date) && !confirmNewRound(nextRoundIndex(rounds))) return { status: 'declined' }
    }

    const { undo } = await withUndo(PLAN_TABLES, async () => {
      const item = await ensureItem(ref)
      const planned = item && at(item.sets)
      if (!planned) throw new Error('planned set not found')
      const input: NewSetInput = { ...toInput(planned, ctx.parsed), planned_set_id: planned.id }
      const superset = input.set_type === 'superset'
      if (existing) {
        await appendSet(existing.entry.id, input)
        if (superset && !existing.entry.is_superset) await patchEntry(existing.entry.id, { is_superset: true })
        return
      }
      const round = cycle ? (await ensureCycleRound(cycle, ref.date)).round : null
      await createEntryWithSets({
        date: ref.date,
        exercise_id: ref.exerciseId,
        is_superset: superset,
        note_raw: ctx.note_raw,
        note_tags: ctx.parsed.tagKeys,
        cycle_day_label: cycle ? ctx.dayLabel : null,
        cycle_id: cycle?.id ?? null,
        cycle_round_id: round?.id ?? null,
        injury_modified: ctx.injury_modified,
        injury_id: ctx.injury_id,
      }, [input])
      if (cycle) await recordCycleDay(cycle, ctx.dayLabel, ref.date)
    })
    return { status: 'saved', undo: () => enqueue(undo) }
  })
}

/** Take a logged set back out of the log; the plan row it came from becomes unticked. */
export function untickSet(setId: string): Promise<{ undo: () => Promise<void> }> {
  return enqueue(async () => {
    const { undo } = await withUndo(PLAN_TABLES, async () => {
      // A row has one set of numbers: anything corrected after ticking stays with it.
      const s = await db.sets.get(setId)
      if (s?.planned_set_id && !s.deleted) {
        await patchPlannedSet(s.planned_set_id, {
          set_type: s.set_type, weight: s.weight, reps: s.reps, duration_sec: s.duration_sec, per_side: s.per_side, sub_sets: s.sub_sets ?? [],
        })
      }
      await removeSet(setId)
    })
    return { undo: () => enqueue(undo) }
  })
}

/** Change one exercise's plan, storing the day's suggestions first if they aren't yet. */
export function withPlanItem(
  ref: { date: string; exerciseId: string; seeds: PlanSeed[] },
  change: (item: PlanView) => Promise<unknown>,
): Promise<{ undo: () => Promise<void> }> {
  return enqueue(async () => {
    const { undo } = await withUndo(PLAN_TABLES, async () => {
      const item = await ensureItem(ref)
      if (!item) throw new Error('plan item not found')
      await change(item)
    })
    return { undo: () => enqueue(undo) }
  })
}
