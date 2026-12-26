// The selected date's plan: what is stored, plus the cycle day's exercises offered as
// suggestions (pre-filled from last time, not stored until the user touches the plan).
import { useCallback, useEffect, useRef, useState } from 'react'
import { db, getExerciseHistory, getPlan, today, type PlanSeed } from '../../db'
import { exerciseSummary } from '../log/util'
import { suggestedIds, targetsFromLast, type PlanDay, type PlanView } from './plan'

/** An exercise pre-filled with the sets of its last session before `date`. */
export async function seedFor(exerciseId: string, date: string, day: PlanDay | null): Promise<PlanSeed> {
  // Only `.last` is used, which doesn't depend on the measure type.
  const { last } = exerciseSummary(await getExerciseHistory(exerciseId), 'weight_reps', false, date)
  const targets = targetsFromLast(last?.sets ?? [])
  if (!last && (await db.exercises.get(exerciseId))?.default_per_side) targets[0].per_side = true
  return { exercise_id: exerciseId, cycle_id: day?.cycleId ?? null, cycle_day_label: day?.label ?? null, targets }
}

export function usePlan(date: string, day: PlanDay | null) {
  const [state, setState] = useState<{ date: string; items: PlanView[]; suggestions: PlanSeed[] }>({ date, items: [], suggestions: [] })
  const latest = useRef(0)
  const readOnly = date < today()
  const dayKey = JSON.stringify(day)

  /** Resolves once the new state is set, so a caller can wait for it before the next write. */
  const reload = useCallback(async () => {
    const run = ++latest.current
    const d = JSON.parse(dayKey) as PlanDay | null
    const items = await getPlan(date)
    const ids = readOnly ? [] : suggestedIds(items.map((p) => p.item), d)
    const suggestions = await Promise.all(ids.map((id) => seedFor(id, date, d)))
    if (run === latest.current) setState({ date, items, suggestions })
  }, [date, dayKey, readOnly])

  useEffect(() => { void reload() }, [reload])

  const fresh = state.date === date // never show one date's plan under another
  return { items: fresh ? state.items : [], suggestions: fresh ? state.suggestions : [], readOnly, reload }
}
