import { describe, it, expect } from 'vitest'
import type { ExerciseSet, PlanItem, PlannedSet } from '../../supabase/types'
import { formatTarget, hasValues, itemProgress, planVsActual, rowStates, suggestedIds, targetsFromLast, visibleItems, withLogged, type PlanTarget } from './plan'

const sync = { user_id: 'u', updated_at: '2026-12-25T00:00:00.000Z', deleted: false }
const target = (o: Partial<PlanTarget> = {}): PlanTarget => ({ set_type: 'normal', weight: null, reps: null, duration_sec: null, per_side: false, sub_sets: [], ...o })
const planned = (id: string, o: Partial<PlannedSet> = {}): PlannedSet => ({ ...sync, ...target(), id, plan_item_id: 'i1', set_index: 1, ...o })
const logged = (id: string, plannedId: string | null, o: Partial<ExerciseSet> = {}): ExerciseSet => ({ ...sync, ...target(), id, entry_id: 'e1', set_index: 1, planned_set_id: plannedId, ...o })
const item = (id: string, o: Partial<PlanItem> = {}): PlanItem => ({ ...sync, id, date: '2026-12-25', exercise_id: 'x1', sort_order: 1, cycle_id: null, cycle_day_label: null, source: 'manual', ai_proposal_id: null, ...o })

describe('rowStates', () => {
  const rows = [planned('p1'), planned('p2'), planned('p3')]
  it('makes the first unticked row current', () => {
    expect(rowStates(rows, [logged('s1', 'p1')])).toEqual(['done', 'current', 'planned'])
  })
  it('handles rows ticked out of order', () => {
    expect(rowStates(rows, [logged('s1', 'p2')])).toEqual(['current', 'done', 'planned'])
  })
  it('ignores deleted logged sets', () => {
    expect(rowStates(rows, [logged('s1', 'p1', { deleted: true })])).toEqual(['current', 'planned', 'planned'])
  })
})

describe('itemProgress', () => {
  it.each([[0, 'todo'], [1, 'doing'], [3, 'done'], [4, 'done']] as const)('%i of 3 is %s', (n, state) => {
    expect(itemProgress(3, n)).toEqual({ done: n, total: 3, state })
  })
})

describe('formatTarget', () => {
  it('collapses identical sets', () => {
    const t = target({ weight: 80, reps: 8 })
    expect(formatTarget([t, t, t], 'weight_reps')).toBe('3×8 @80')
    const r = target({ reps: 8 })
    expect(formatTarget([r, r, r], 'reps_only')).toBe('3×8')
    const d = target({ duration_sec: 60 })
    expect(formatTarget([d, d, d], 'duration')).toBe('3×1:00')
  })
  it('lists differing sets', () => {
    expect(formatTarget([target({ weight: 80, reps: 8 }), target({ weight: 85, reps: 6 })], 'weight_reps')).toBe('8@80 · 6@85')
  })
  it('is empty without numbers', () => {
    expect(formatTarget([target()], 'weight_reps')).toBe('')
  })
})

describe('targets', () => {
  it('copies the numbers of the last session but not its notes or metrics', () => {
    expect(targetsFromLast([logged('s1', 'old', { weight: 80, reps: 8, note: 'hard', calories: 10 })])).toEqual([target({ weight: 80, reps: 8 })])
  })
  it('starts with one blank set when there is no history', () => {
    expect(targetsFromLast([])).toEqual([target()])
  })
  it('knows whether a target has numbers', () => {
    expect(hasValues(target())).toBe(false)
    expect(hasValues(target({ duration_sec: 30 }))).toBe(true)
  })
})

describe('planVsActual', () => {
  it('counts only sets linked to this plan', () => {
    const plan = [{ item: item('i1'), sets: [planned('p1'), planned('p2'), planned('p3')] }]
    expect(planVsActual(plan, [logged('s1', 'p1'), logged('s2', 'p2'), logged('s3', null)])).toEqual({ planned: 3, done: 2 })
  })
})

describe('visibleItems', () => {
  it('shows one item per exercise regardless of input order', () => {
    const a = item('a'), b = item('b')
    expect(visibleItems([a, b]).map((i) => i.id)).toEqual(['a'])
    expect(visibleItems([b, a]).map((i) => i.id)).toEqual(['a'])
  })
  it('drops deleted items and sorts', () => {
    expect(visibleItems([item('a', { deleted: true }), item('b', { exercise_id: 'x2', sort_order: 5 }), item('c', { sort_order: 2 })]).map((i) => i.id)).toEqual(['c', 'b'])
  })
})

describe('suggestedIds', () => {
  const day = { cycleId: 'c', label: 'A', exerciseIds: ['x1', 'x2'] }
  it('suggests the whole day while nothing is planned', () => {
    expect(suggestedIds([], day)).toEqual(['x1', 'x2'])
    expect(suggestedIds([], null)).toEqual([])
  })
  it('stops once that day is stored, so a removed exercise stays removed', () => {
    expect(suggestedIds([item('a', { cycle_id: 'c', cycle_day_label: 'A' })], day)).toEqual([])
  })
  it('suggests what is missing when another day was planned', () => {
    expect(suggestedIds([item('a', { cycle_id: 'c', cycle_day_label: 'B' })], day)).toEqual(['x2'])
  })
})

it('withLogged shows the logged numbers of ticked rows', () => {
  const rows = [planned('p1', { reps: 8 }), planned('p2', { reps: 8 })]
  expect(withLogged(rows, [logged('s1', 'p1', { reps: 7 })]).map((t) => t.reps)).toEqual([7, 8])
})
