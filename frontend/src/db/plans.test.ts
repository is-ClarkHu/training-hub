// Real Dexie on fake-indexeddb: these helpers are mostly transactions and indexes, so a
// mocked table would test nothing.
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../supabase/client', () => ({ supabase: {}, currentUserId: () => 'u1' }))

const {
  db, clearLocalDb, createCycle, createEntryWithSets, createExercise, ensureCycleRound, getCycleRounds, getEntries, getSetsByEntryIds,
  mergeExercises, recordCycleDay, updateEntry, appendSet, patchSet, removeSet,
  addPlanItems, addPlannedSet, clearPlan, getAllPlans, getPlan, patchPlannedSet, removePlanItem, removePlannedSet, reorderPlan,
} = await import('./index')
const { draftsToSetInputs, setToDraft } = await import('../features/log/util')
const { parseNote } = await import('../translation')

const D = '2026-12-25'
const t = (weight: number | null, reps: number | null) => ({ set_type: 'normal' as const, weight, reps, duration_sec: null, per_side: false, sub_sets: [] })
const seed = (exercise_id: string, ...targets: ReturnType<typeof t>[]) => ({ exercise_id, cycle_id: null, cycle_day_label: null, targets })
const setsOf = async (entryId: string) => (await getSetsByEntryIds([entryId]))[entryId] ?? []

beforeEach(async () => { await clearLocalDb() })

describe('plan writes', () => {
  it('round-trips items and targets in order', async () => {
    await addPlanItems(D, [seed('x1', t(80, 8), t(85, 6)), seed('x2', t(20, 12))])
    const plan = await getPlan(D)
    expect(plan.map((p) => p.item.exercise_id)).toEqual(['x1', 'x2'])
    expect(plan[0].sets.map((s) => [s.set_index, s.weight, s.reps])).toEqual([[1, 80, 8], [2, 85, 6]])
    expect(await getPlan('2026-12-26')).toEqual([])
  })
  it('does not plan the same exercise twice', async () => {
    await addPlanItems(D, [seed('x1', t(80, 8))])
    await addPlanItems(D, [seed('x1', t(1, 1)), seed('x2', t(2, 2))])
    expect((await getPlan(D)).map((p) => [p.item.exercise_id, p.sets.length, p.sets[0].weight])).toEqual([['x1', 1, 80], ['x2', 1, 2]])
  })
  it('edits, adds and removes planned sets', async () => {
    const [p] = await addPlanItems(D, [seed('x1', t(80, 8), t(80, 8))])
    await patchPlannedSet(p.sets[0].id, { reps: 5 })
    await removePlannedSet(p.sets[1].id)
    const added = await addPlannedSet(p.item.id, t(90, 3))
    expect(added.set_index).toBe(2)
    expect((await getPlan(D))[0].sets.map((s) => [s.weight, s.reps])).toEqual([[80, 5], [90, 3]])
  })
  it('reorders', async () => {
    const [a, b] = await addPlanItems(D, [seed('x1', t(1, 1)), seed('x2', t(1, 1))])
    await reorderPlan([b.item.id, a.item.id])
    expect((await getPlan(D)).map((p) => p.item.exercise_id)).toEqual(['x2', 'x1'])
  })
  it('removing or clearing a plan keeps what was logged', async () => {
    const [p] = await addPlanItems(D, [seed('x1', t(80, 8)), seed('x2', t(1, 1))])
    const { entry } = await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ weight: 80, reps: 8, planned_set_id: p.sets[0].id }])
    await removePlanItem(p.item.id)
    expect((await getPlan(D)).map((x) => x.item.exercise_id)).toEqual(['x2'])
    await clearPlan(D)
    expect(await getPlan(D)).toEqual([])
    expect(await getAllPlans()).toEqual({})
    expect(await setsOf(entry.id)).toHaveLength(1)
  })
  it('shows the copy with ticked sets when two devices planned the same exercise', async () => {
    const [a] = await addPlanItems(D, [seed('x1', t(80, 8))])
    const b = { ...a.item, id: a.item.id === 'zz' ? 'zy' : 'zz', sort_order: 99 } // loses every tie-break
    await db.plan_items.add(b)
    await db.planned_sets.add({ ...a.sets[0], id: 'zz-set', plan_item_id: b.id })
    await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ reps: 8, planned_set_id: 'zz-set' }])
    expect((await getPlan(D)).map((p) => p.item.id)).toEqual(['zz'])
    expect((await getAllPlans())[D].map((p) => p.item.id)).toEqual(['zz'])
  })
  it('follows an exercise merge', async () => {
    const mk = (n: string) => createExercise({ name_zh: n, name_en: n, body_parts: ['chest'], measure_type: 'weight_reps' })
    const [from, into] = [await mk('a'), await mk('b')]
    await addPlanItems(D, [seed(from.id, t(1, 1))])
    await mergeExercises(from.id, into.id)
    expect((await getPlan(D))[0].item.exercise_id).toBe(into.id)
  })
})

describe('per-set writes', () => {
  it('appends after the last live set', async () => {
    const { entry } = await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ reps: 8 }])
    expect((await appendSet(entry.id, { reps: 7 })).set_index).toBe(2)
    expect((await appendSet(entry.id, { reps: 6 })).set_index).toBe(3)
  })
  it('patches one set', async () => {
    const { entry, sets } = await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ weight: 80, reps: 8 }])
    await patchSet(sets[0].id, { reps: 6 })
    expect((await setsOf(entry.id))[0]).toMatchObject({ id: sets[0].id, weight: 80, reps: 6 })
  })
  it('keeps the entry superset flag in step', async () => {
    const { entry, sets } = await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ reps: 8 }])
    await patchSet(sets[0].id, { set_type: 'superset' })
    expect((await getEntries())[0]).toMatchObject({ id: entry.id, is_superset: true })
    await patchSet(sets[0].id, { set_type: 'normal' })
    expect((await getEntries())[0].is_superset).toBe(false)
  })
  it('deletes the entry with its last set and rolls the round back', async () => {
    const cycle = await createCycle({ name: 'c', days: ['A', 'B'].map((label) => ({ label, title: label, body_parts: [], exercise_ids: [] })) } as never)
    const { round } = await ensureCycleRound(cycle, D)
    const { sets } = await createEntryWithSets({ date: D, exercise_id: 'x1', cycle_id: cycle.id, cycle_day_label: 'A', cycle_round_id: round.id }, [{ reps: 8 }, { reps: 7 }])
    await recordCycleDay(cycle, 'A', D)
    expect((await getCycleRounds(cycle.id))[0].completed_labels).toEqual(['A'])
    expect(await removeSet(sets[1].id)).toEqual({ entryDeleted: false })
    expect(await getEntries()).toHaveLength(1)
    expect(await removeSet(sets[0].id)).toEqual({ entryDeleted: true })
    expect(await getEntries()).toHaveLength(0)
    expect((await getCycleRounds(cycle.id))[0].completed_labels).toEqual([])
  })
  it('keeps the planned link when the entry is edited in the edit dialog', async () => {
    const { entry, sets } = await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ weight: 80, reps: 8, planned_set_id: 'p1' }, { weight: 80, reps: 8 }])
    const inputs = draftsToSetInputs(sets.map((s) => setToDraft(s)), 'weight_reps', parseNote(''))
    expect('planned_set_id' in inputs[1]).toBe(false)
    await updateEntry(entry.id, {}, inputs)
    expect((await setsOf(entry.id)).map((s) => s.planned_set_id)).toEqual(['p1', undefined])
  })
})

it('uses the real schema version', () => { expect(db.verno).toBe(11) })
