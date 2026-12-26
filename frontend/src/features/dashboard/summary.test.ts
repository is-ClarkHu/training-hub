// The numbers and charts that replaced the all-time tiles: they must describe the
// recent past, and count sets rather than logged rows.
import { describe, it, expect } from 'vitest'
import { activityByMonth, partBalance, progressionSeries, recentRecords, weekSummary, weeklySets } from './stats'
import type { Exercise, ExerciseSet, WorkoutEntry } from '../../supabase/types'

const TODAY = '2026-12-23' // a Wednesday; the week starts Monday 12-21

const ex = (id: string, part: string, o: Partial<Exercise> = {}): Exercise =>
  ({ id, name_zh: id, name_en: id, body_parts: [part], measure_type: 'weight_reps', ...o } as unknown as Exercise)
const EX: Record<string, Exercise> = {
  bench: ex('bench', 'chest'),
  row: ex('row', 'back'),
  curl: ex('curl', 'biceps'),
  dip: ex('dip', 'chest', { assisted: true }),
  run: ex('run', 'cardio'),
  push: ex('push', 'chest', { measure_type: 'reps_only' }),
  band: ex('band', 'chest', { is_rehab: true }),
}

type S = [weight: number | null, reps: number, type?: string]
function data(rows: [date: string, exId: string, sets: S[]][]) {
  const entries: WorkoutEntry[] = []
  const sets: Record<string, ExerciseSet[]> = {}
  rows.forEach(([date, exercise_id, ss], i) => {
    const id = `e${i}`
    entries.push({ id, date, exercise_id, note_raw: '' } as unknown as WorkoutEntry)
    sets[id] = ss.map(([weight, reps, set_type = 'normal']) => ({ entry_id: id, weight, reps, duration_sec: null, set_type } as unknown as ExerciseSet))
  })
  return { entries, sets, setCountOf: (id: string) => sets[id].filter((s) => s.set_type !== 'warmup').length }
}
const three: S[] = [[100, 5], [100, 5], [100, 5]]

describe('weekSummary', () => {
  it('counts days, working sets and sport hours since Monday', () => {
    const d = data([
      ['2026-12-20', 'bench', three],
      ['2026-12-21', 'bench', [[50, 5, 'warmup'], ...three]],
      ['2026-12-21', 'row', three],
    ])
    const w = weekSummary({ ...d, sessions: [{ date: '2026-12-21', hours: 1 }, { date: '2026-12-22', hours: 1.5 }], today: TODAY })
    expect([w.days, w.sets, w.hours]).toEqual([2, 6, 2.5])
  })

  it('averages the four complete weeks before this one, counting rest weeks as zero', () => {
    const d = data([
      ['2026-11-02', 'bench', three],
      ['2026-11-23', 'bench', three],
      ['2026-12-14', 'bench', three],
      ['2026-12-16', 'row', three],
      ['2026-12-21', 'row', three],
    ])
    expect(weekSummary({ ...d, sessions: [], today: TODAY }).avg).toEqual({ days: 0.75, sets: 2.25, hours: 0 })
  })

  it('does not dilute a new account’s average with weeks before its first record', () => {
    const d = data([['2026-12-14', 'bench', three]])
    expect(weekSummary({ ...d, sessions: [], today: TODAY }).avg).toEqual({ days: 1, sets: 3, hours: 0 })
  })

  it('has no average in the first week', () => {
    const d = data([['2026-12-21', 'bench', three]])
    expect(weekSummary({ ...d, sessions: [], today: TODAY }).avg).toBeNull()
  })
})

describe('recentRecords', () => {
  const rec = (rows: Parameters<typeof data>[0]) => { const d = data(rows); return recentRecords(d.entries, d.sets, EX, TODAY) }

  it('is an exercise whose best in the last 30 days beats everything before', () => {
    expect(rec([['2026-10-01', 'bench', [[100, 5]]], ['2026-12-10', 'bench', [[105, 5]]]])).toEqual(['bench'])
  })
  it('counts more reps at the same weight', () => {
    expect(rec([['2026-10-01', 'bench', [[100, 5]]], ['2026-12-10', 'bench', [[100, 7]]]])).toEqual(['bench'])
  })
  it('ignores first-time exercises, ties, warmups and rehab', () => {
    expect(rec([
      ['2026-12-10', 'row', [[100, 5]]],
      ['2026-10-01', 'bench', [[100, 5]]], ['2026-12-10', 'bench', [[100, 5], [200, 5, 'warmup']]],
      ['2026-10-01', 'band', [[10, 5]]], ['2026-12-10', 'band', [[20, 5]]],
    ])).toEqual([])
  })
  it('treats less assistance as better', () => {
    expect(rec([['2026-10-01', 'dip', [[40, 8]]], ['2026-12-10', 'dip', [[30, 8]]]])).toEqual(['dip'])
    expect(rec([['2026-10-01', 'dip', [[30, 8]]], ['2026-12-10', 'dip', [[40, 8]]]])).toEqual([])
  })
  it('uses the best single set for reps-only moves, newest record first', () => {
    expect(rec([
      ['2026-10-01', 'push', [[null, 20]]], ['2026-12-05', 'push', [[null, 25]]],
      ['2026-10-01', 'bench', [[100, 5]]], ['2026-12-10', 'bench', [[110, 5]]],
    ])).toEqual(['bench', 'push'])
  })
})

describe('weeklySets', () => {
  it('sums working sets, not logged exercises', () => {
    const d = data([['2026-12-14', 'bench', three], ['2026-12-21', 'bench', three], ['2026-12-22', 'row', three]])
    expect(weeklySets(d.entries, d.setCountOf, 3, TODAY)).toEqual({ labels: ['12/7', '12/14', '12/21'], data: [0, 3, 6] })
  })
})

describe('partBalance', () => {
  it('compares the last 28 days with the 28 before, folding biceps into arms', () => {
    const d = data([
      ['2026-12-20', 'bench', three], ['2026-12-20', 'curl', three], ['2026-12-21', 'curl', three],
      ['2026-11-26', 'row', three], ['2026-11-25', 'row', three], ['2026-09-01', 'row', three], ['2026-12-20', 'run', three],
    ])
    const rows = partBalance(d.entries, EX, d.setCountOf, TODAY)
    const of = (p: string) => rows.find((r) => r.part === p)
    expect(rows[0]).toEqual({ part: 'arms', sets: 6, prev: 0 })
    expect(of('chest')).toEqual({ part: 'chest', sets: 3, prev: 0 })
    expect(of('back')).toEqual({ part: 'back', sets: 3, prev: 3 })
    expect(of('biceps')).toBeUndefined()
    expect(of('cardio')).toBeUndefined()
    expect(of('legs')).toEqual({ part: 'legs', sets: 0, prev: 0 })
  })
})

describe('activityByMonth', () => {
  it('counts training days, so two exercises in one session are one day', () => {
    const d = data([['2026-12-21', 'bench', three], ['2026-12-21', 'row', three], ['2026-11-02', 'push', [[null, 20]]]])
    const a = activityByMonth(d.entries, [{ date: '2026-12-21', hours: 1 }, { date: '2026-12-21', hours: 2 }], EX, d.setCountOf, 2, TODAY)
    expect(a.months).toEqual(['2026-11', '2026-12'])
    expect(a.days).toEqual({ gym: [0, 1], bodyweight: [1, 0], sport: [0, 1] })
    expect(a.volume).toEqual({ gym: [0, 6], bodyweight: [1, 0], sport: [0, 3] })
  })
})

describe('progressionSeries', () => {
  it('plots estimated 1RM per date, most-trained exercises first', () => {
    const d = data([
      ['2026-12-01', 'dip', [[40, 8]]],
      ['2026-12-01', 'bench', [[100, 5], [90, 12]]],
      ['2026-12-08', 'bench', [[105, 5]]],
      ['2026-12-08', 'push', [[null, 20]]],
    ])
    const p = progressionSeries(d.entries, d.sets, EX, 'chest', 'weight_reps')
    expect(p.dates).toEqual(['2026-12-01', '2026-12-08'])
    expect(p.series).toEqual([
      { exId: 'bench', points: [{ value: 126, label: '90×12' }, { value: 123, label: '105×5' }] },
      { exId: 'dip', points: [{ value: 40, label: '40×8' }, null] }]) // assistance itself: a 1RM of it means nothing
  })
  it('plots the best single set for reps-only moves and caps the number of lines', () => {
    const d = data([['2026-12-01', 'push', [[null, 20], [null, 15]]]])
    expect(progressionSeries(d.entries, d.sets, EX, 'chest', 'reps_only').series[0].points[0]).toEqual({ value: 20, label: '20' })
    expect(progressionSeries(d.entries, d.sets, EX, 'chest', 'reps_only', 0).series).toEqual([])
  })
})
