import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TickContext, TickRow } from './tick'

vi.mock('../../supabase/client', () => ({ supabase: {}, currentUserId: () => 'u1' }))

const {
  addPlanItems, clearLocalDb, createCycle, createEntryWithSets, db, ensureCycleRound, getCycleRounds, getEntries,
  getEntryCycleAssignments, getPlan, getSetsByEntryIds, patchPlannedSet, patchSet, recordCycleDay,
} = await import('../../db')
const { getLoggedSets, PLAN_TABLES, tickSet, untickSet, withPlanItem } = await import('./tick')
const { parseNote } = await import('../../translation')

const D = '2026-12-25'
const target = (reps: number | null) => ({ set_type: 'normal' as const, weight: 80, reps, duration_sec: null, per_side: false, sub_sets: [] })
const seed = { exercise_id: 'x1', cycle_id: null, cycle_day_label: null, targets: [target(8), target(7), target(6)] }
const row = (r: string | number): TickRow => ({ date: D, exerciseId: 'x1', row: r, seeds: [seed] })
const ctx = (o: Partial<TickContext> = {}): TickContext => ({ cycle: null, dayLabel: '', note_raw: '', parsed: parseNote(''), injury_modified: null, injury_id: null, ...o })
const yes = () => true
const mkCycle = (...labels: string[]) => createCycle({ name: 'c', days: labels.map((label) => ({ label, title: label, body_parts: [], exercise_ids: [] })) } as never)
const liveSets = async () => Object.values(await getSetsByEntryIds((await getEntries()).map((e) => e.id))).flat()
const dump = async () => Object.fromEntries(await Promise.all(PLAN_TABLES.map(async (t) => [t, await db.table(t).toArray()])))

beforeEach(async () => { await clearLocalDb() })

describe('tickSet', () => {
  it('creates the entry on the first tick and appends on the next', async () => {
    await tickSet(row(0), ctx({ note_raw: 'felt good', injury_modified: 'reduced', injury_id: 'inj' }), yes)
    await tickSet(row(1), ctx(), yes)
    const entries = await getEntries()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ date: D, exercise_id: 'x1', note_raw: 'felt good', injury_modified: 'reduced', injury_id: 'inj' })
    expect((await liveSets()).map((s) => [s.set_index, s.weight, s.reps])).toEqual([[1, 80, 8], [2, 80, 7]])
  })
  it('stores the suggestion once and links the set to it', async () => {
    await tickSet(row(0), ctx(), yes)
    const plan = await getPlan(D)
    expect(plan).toHaveLength(1)
    expect((await liveSets())[0].planned_set_id).toBe(plan[0].sets[0].id)
  })
  it('logs the numbers as edited before ticking', async () => {
    const [p] = await addPlanItems(D, [seed])
    await patchPlannedSet(p.sets[0].id, { reps: 5 })
    await tickSet(row(p.sets[0].id), ctx(), yes)
    expect((await liveSets())[0].reps).toBe(5)
  })
  it('writes nothing for a row without numbers', async () => {
    const before = await dump()
    const r = await tickSet({ ...row(0), seeds: [{ ...seed, targets: [{ ...target(null), weight: null }] }] }, ctx(), yes)
    expect(r.status).toBe('empty')
    expect(await dump()).toEqual(before)
  })
  it('survives a double tap', async () => {
    const [a, b] = await Promise.all([tickSet(row(0), ctx(), yes), tickSet(row(0), ctx(), yes)])
    expect([a.status, b.status]).toEqual(['saved', 'already'])
    expect(await liveSets()).toHaveLength(1)
  })
  it('puts two rows ticked at once into one entry', async () => {
    await Promise.all([tickSet(row(0), ctx(), yes), tickSet(row(1), ctx(), yes)])
    expect(await getEntries()).toHaveLength(1)
    expect(await liveSets()).toHaveLength(2)
  })
  it('does not append to an entry logged the old way', async () => {
    await createEntryWithSets({ date: D, exercise_id: 'x1' }, [{ reps: 1 }])
    await tickSet(row(0), ctx(), yes)
    expect(await getEntries()).toHaveLength(2)
    expect(await getLoggedSets(D, 'x1')).toHaveLength(2)
  })
  it('files into the cycle exactly like the Save button', async () => {
    const shape = async (cycleId: string) => {
      const e = (await getEntries()).find((x) => x.cycle_id === cycleId)!
      const rounds = await getCycleRounds(cycleId)
      const a = (await getEntryCycleAssignments()).filter((x) => x.cycle_id === cycleId)
      return {
        label: e.cycle_day_label, inRound: rounds.findIndex((r) => r.id === e.cycle_round_id),
        rounds: rounds.map((r) => [r.index, r.started_on, r.ended_on, r.completed_labels]),
        assigned: a.map((x) => [x.entry_id === e.id, x.cycle_round_id === e.cycle_round_id, x.cycle_day_label]),
      }
    }
    const saved = await mkCycle('A', 'B')
    const { round } = await ensureCycleRound(saved, D)
    await createEntryWithSets({ date: D, exercise_id: 'x1', cycle_id: saved.id, cycle_day_label: 'A', cycle_round_id: round.id }, [{ reps: 8 }])
    await recordCycleDay(saved, 'A', D)
    const ticked = await mkCycle('A', 'B')
    await tickSet(row(0), ctx({ cycle: ticked, dayLabel: 'A' }), yes)
    expect(await shape(ticked.id)).toEqual(await shape(saved.id))
  })
  it('asks before opening a round and writes nothing when declined', async () => {
    const cycle = await mkCycle('A')
    const before = await dump()
    const confirm = vi.fn(() => false)
    expect((await tickSet(row(0), ctx({ cycle, dayLabel: 'A' }), confirm)).status).toBe('declined')
    expect(confirm).toHaveBeenCalledWith(1)
    expect(await dump()).toEqual(before)
  })
  it('asks once: later ticks join the entry even when its round is complete', async () => {
    const cycle = await mkCycle('A')
    const confirm = vi.fn(() => true)
    await tickSet(row(0), ctx({ cycle, dayLabel: 'A' }), confirm)
    await tickSet(row(1), ctx({ cycle, dayLabel: 'A' }), confirm)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(await getCycleRounds(cycle.id)).toHaveLength(1)
  })
  it('undoes a tick completely', async () => {
    const cycle = await mkCycle('A', 'B')
    const r = await tickSet(row(0), ctx({ cycle, dayLabel: 'A' }), yes)
    await r.undo!()
    expect(await getEntries()).toEqual([])
    expect(await getPlan(D)).toEqual([])
    expect(await getCycleRounds(cycle.id)).toEqual([])
  })
})

describe('untickSet', () => {
  it('removes the entry with its only set, and undo brings both back', async () => {
    await tickSet(row(0), ctx(), yes)
    const { undo } = await untickSet((await liveSets())[0].id)
    expect(await getEntries()).toEqual([])
    expect(await getPlan(D)).toHaveLength(1)
    await undo()
    expect(await liveSets()).toHaveLength(1)
  })
  it('keeps numbers corrected after ticking', async () => {
    await tickSet(row(0), ctx(), yes)
    const [s] = await liveSets()
    await patchSet(s.id, { reps: 3 })
    await untickSet(s.id)
    expect((await getPlan(D))[0].sets[0].reps).toBe(3)
  })
  it('can be ticked again', async () => {
    await tickSet(row(0), ctx(), yes)
    await untickSet((await liveSets())[0].id)
    expect((await tickSet(row(0), ctx(), yes)).status).toBe('saved')
    expect(await liveSets()).toHaveLength(1)
  })
})

describe('withPlanItem', () => {
  const other = { ...seed, exercise_id: 'x2' }
  it('stores the whole suggested day on the first edit, as one undo step', async () => {
    const { undo } = await withPlanItem({ date: D, exerciseId: 'x1', seeds: [seed, other] }, (p) => patchPlannedSet(p.sets[0].id, { reps: 5 }))
    const plan = await getPlan(D)
    expect(plan.map((p) => p.item.exercise_id)).toEqual(['x1', 'x2'])
    expect(plan[0].sets[0].reps).toBe(5)
    await undo()
    expect(await getPlan(D)).toEqual([])
  })
  it('does not store seeds twice', async () => {
    const ref = { date: D, exerciseId: 'x1', seeds: [seed, other] }
    await Promise.all([withPlanItem(ref, async () => {}), withPlanItem(ref, async () => {})])
    expect(await getPlan(D)).toHaveLength(2)
  })
})
