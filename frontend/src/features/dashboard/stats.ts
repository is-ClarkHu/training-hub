// Pure analytics over the local store, shared by the Dashboard (§8) and the
// Cycle muscle-recovery panel (§6B).
import {
  type BodyPart,
  type Exercise,
  type ExerciseSet,
  type MeasureType,
  type OptionalTracker,
  type WorkoutEntry,
} from '../../supabase/types'
import { categoryKeys, isMuscleCategory } from '../../categories'
import { entryModule, exerciseKind } from '../log/util'

export function daysSince(date: string): number {
  const start = new Date(`${date}T00:00:00`)
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  return Math.max(0, Math.round((now.getTime() - start.getTime()) / 86_400_000))
}

function mondayOf(d: Date): Date {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7))
  return x
}

export interface Recovery {
  bodyPart: BodyPart
  lastDate: string | null
  daysAgo: number | null
}

/** Days since each body part was last trained (§6B). */
export function muscleRecovery(entries: WorkoutEntry[], exById: Record<string, Exercise>): Recovery[] {
  const last: Partial<Record<BodyPart, string>> = {}
  for (const e of entries) {
    const ex = exById[e.exercise_id]
    if (!ex) continue
    for (const bp of ex.body_parts) {
      const cur = last[bp]
      if (!cur || e.date > cur) last[bp] = e.date
    }
  }
  return categoryKeys().filter(isMuscleCategory).map((bp) => {
    const d = last[bp] ?? null
    return { bodyPart: bp, lastDate: d, daysAgo: d ? daysSince(d) : null }
  })
}

export type ActivityKey = 'gym' | 'bodyweight' | 'sport'
export interface ActivityMonthly {
  months: string[]                       // 'YYYY-MM', oldest → newest
  days: Record<ActivityKey, number[]>    // days trained per month (one value per month)
  volume: Record<ActivityKey, number[]>  // gym/bodyweight = working sets; sport = hours
}

/**
 * Days per calendar month with gym / bodyweight / sport, plus each one's volume
 * (working sets, or HOURS for sport). Days are the one unit all three share, so they
 * can sit on one axis; volume is for the tooltip.
 */
export function activityByMonth(
  entries: WorkoutEntry[],
  sessions: { date: string; hours: number }[],
  exById: Record<string, Exercise>,
  setCountOf: (id: string) => number,
  monthsBack = 6,
  today = isoOf(new Date()),
): ActivityMonthly {
  const [y, m] = today.split('-').map(Number)
  const months = Array.from({ length: monthsBack }, (_, i) => isoOf(new Date(y, m - monthsBack + i, 1)).slice(0, 7))
  const zeros = (): number[] => new Array(monthsBack).fill(0)
  const seen: Record<ActivityKey, Set<string>> = { gym: new Set(), bodyweight: new Set(), sport: new Set() }
  const days: Record<ActivityKey, number[]> = { gym: zeros(), bodyweight: zeros(), sport: zeros() }
  const volume: Record<ActivityKey, number[]> = { gym: zeros(), bodyweight: zeros(), sport: zeros() }
  const add = (k: ActivityKey, date: string, amount: number): void => {
    const i = months.indexOf(date.slice(0, 7))
    if (i < 0) return
    volume[k][i] += amount
    if (!seen[k].has(date)) { seen[k].add(date); days[k][i] += 1 }
  }
  for (const e of entries) {
    const ex = exById[e.exercise_id]
    if (ex) add(exerciseKind(ex), e.date, setCountOf(e.id))
  }
  for (const s of sessions) add('sport', s.date, s.hours)
  return { months, days, volume }
}

/** Working sets per week for the last `weeks` weeks (oldest → newest). */
export function weeklySets(
  entries: WorkoutEntry[], setCountOf: (id: string) => number, weeks = 8, today = isoOf(new Date()),
): { labels: string[]; data: number[] } {
  const thisMon = isoOf(mondayOf(new Date(`${today}T00:00:00`)))
  const mondays = Array.from({ length: weeks }, (_, i) => addDaysIso(thisMon, -7 * (weeks - 1 - i)))
  const data = mondays.map((mon) => {
    const end = addDaysIso(mon, 7)
    return entries.filter((e) => e.date >= mon && e.date < end).reduce((n, e) => n + setCountOf(e.id), 0)
  })
  return { labels: mondays.map((m) => `${Number(m.slice(5, 7))}/${Number(m.slice(8))}`), data }
}

export interface WeekTotals { days: number; sets: number; hours: number }

/** This week so far (Monday on), next to the average of the four complete weeks before
 *  it. Weeks before the very first record don't count; a week of rest does. */
export function weekSummary({ entries, sessions, setCountOf, today = isoOf(new Date()) }: {
  entries: WorkoutEntry[]
  sessions: { date: string; hours: number }[]
  setCountOf: (id: string) => number
  today?: string
}): WeekTotals & { avg: WeekTotals | null } {
  const monday = isoOf(mondayOf(new Date(`${today}T00:00:00`)))
  const between = (from: string, to: string): WeekTotals => {
    const es = entries.filter((e) => e.date >= from && e.date < to)
    const ss = sessions.filter((s) => s.date >= from && s.date < to)
    return {
      days: new Set([...es, ...ss].map((r) => r.date)).size,
      sets: es.reduce((n, e) => n + setCountOf(e.id), 0),
      hours: ss.reduce((n, s) => n + s.hours, 0),
    }
  }
  const first = [...entries, ...sessions].reduce((m, r) => (r.date < m ? r.date : m), today)
  const weeks = [1, 2, 3, 4].filter((n) => addDaysIso(monday, -7 * (n - 1)) > first).length
  const past = between(addDaysIso(monday, -7 * weeks), monday)
  return {
    ...between(monday, addDaysIso(today, 1)),
    avg: weeks ? { days: past.days / weeks, sets: past.sets / weeks, hours: past.hours / weeks } : null,
  }
}

export interface PartBalance { part: BodyPart; sets: number; prev: number }

/** Working sets per body part over the last 28 days and the 28 before, biggest first.
 *  Each entry counts once, toward its module (deadlift isn't both back and legs), and
 *  biceps/triceps fold into arms. Untrained muscles stay in, at zero: that's the gap
 *  worth seeing. Warm-up and cardio aren't body parts, so they're left out. */
export function partBalance(
  entries: WorkoutEntry[], exById: Record<string, Exercise>, setCountOf: (id: string) => number, today = isoOf(new Date()),
): PartBalance[] {
  const fold = (p: string): string => (p === 'biceps' || p === 'triceps' ? 'arms' : p)
  const out = new Map<string, PartBalance>()
  for (const k of categoryKeys()) if (isMuscleCategory(k)) out.set(fold(k), { part: fold(k), sets: 0, prev: 0 })
  const from = addDaysIso(today, -27)
  const prevFrom = addDaysIso(today, -55)
  for (const e of entries) {
    const mod = entryModule(e, exById[e.exercise_id])
    const n = setCountOf(e.id)
    if (!mod || !n || e.date > today || e.date < prevFrom) continue
    const row = out.get(fold(mod))
    if (!row) continue
    if (e.date >= from) row.sets += n
    else row.prev += n
  }
  return [...out.values()].sort((a, b) => b.sets - a.sets || b.prev - a.prev)
}

interface Best { score: number; value: number; label: string }

/** The best single set of an entry, scored so that higher is always better. */
function bestSet(ex: Exercise, sets: ExerciseSet[]): Best | null {
  let best: Best | null = null
  for (const s of sets) {
    if (s.set_type === 'warmup') continue
    for (const v of [s, ...(s.sub_sets ?? [])]) {
      let cur: Best | null = null
      if (ex.measure_type === 'weight_reps') {
        if (v.weight == null || !v.reps) continue
        const label = `${v.weight}×${v.reps}`
        // Assisted moves log the HELP, so a 1RM of it means nothing: less is better,
        // and more reps break a tie.
        cur = ex.assisted
          ? { score: -v.weight + v.reps / 1000, value: v.weight, label }
          : { score: e1RM(v.weight, v.reps), value: e1RM(v.weight, v.reps), label }
      } else if (ex.measure_type === 'reps_only') {
        if (v.reps) cur = { score: v.reps, value: v.reps, label: `${v.reps}` }
      } else if (v.duration_sec) {
        const min = Math.round((v.duration_sec / 60) * 10) / 10
        cur = { score: v.duration_sec, value: min, label: `${min}` }
      }
      if (cur && (!best || cur.score > best.score)) best = cur
    }
  }
  return best
}

/** Exercises whose best set in the last `days` days beats everything before them,
 *  newest first. A first-ever session is a baseline, not a record. */
export function recentRecords(
  entries: WorkoutEntry[], setsByEntry: Record<string, ExerciseSet[]>, exById: Record<string, Exercise>,
  today = isoOf(new Date()), days = 30,
): string[] {
  const from = addDaysIso(today, -(days - 1))
  const before: Record<string, number> = {}
  const recent: Record<string, { score: number; date: string }> = {}
  for (const e of entries) {
    const ex = exById[e.exercise_id]
    if (!ex || ex.is_rehab || e.date > today || !ex.body_parts.some(isMuscleCategory)) continue
    const score = bestSet(ex, setsByEntry[e.id] ?? [])?.score
    if (score == null) continue
    if (e.date < from) before[ex.id] = Math.max(before[ex.id] ?? -Infinity, score)
    else if (!recent[ex.id] || score > recent[ex.id].score) recent[ex.id] = { score, date: e.date }
  }
  return Object.entries(recent)
    .filter(([id, r]) => id in before && r.score > before[id])
    .sort(([, a], [, b]) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map(([id]) => id)
}

export interface ProgressionSeries {
  dates: string[]
  /** One point per date, null where the exercise wasn't trained. */
  series: { exId: string; points: ({ value: number; label: string } | null)[] }[]
}

/** Best set per date for a category's most-trained exercises, one unit at a time:
 *  weight as estimated 1RM, reps as reps, duration as minutes. */
export function progressionSeries(
  entries: WorkoutEntry[], setsByEntry: Record<string, ExerciseSet[]>, exById: Record<string, Exercise>,
  category: string, measure: MeasureType, max = 5,
): ProgressionSeries {
  const byEx = new Map<string, Map<string, Best>>()
  for (const e of entries) {
    const ex = exById[e.exercise_id]
    if (!ex || ex.is_rehab || ex.measure_type !== measure || !ex.body_parts.includes(category)) continue
    const best = bestSet(ex, setsByEntry[e.id] ?? [])
    if (!best) continue
    const byDate = byEx.get(ex.id) ?? new Map<string, Best>()
    if (best.score > (byDate.get(e.date)?.score ?? -Infinity)) byDate.set(e.date, best)
    byEx.set(ex.id, byDate)
  }
  const top = [...byEx].sort(([, a], [, b]) => b.size - a.size).slice(0, max)
  const dates = [...new Set(top.flatMap(([, m]) => [...m.keys()]))].sort()
  return {
    dates,
    series: top.map(([exId, m]) => ({
      exId,
      points: dates.map((d) => { const b = m.get(d); return b ? { value: b.value, label: b.label } : null }),
    })),
  }
}

/** Estimated 1RM, Epley formula (§8). */
export function e1RM(weight: number, reps: number): number {
  return Math.round(weight * (1 + reps / 30))
}

// ── daily intensity calendar (§8 signature) ──────────────────

export interface CalendarSession {
  date: string
  sport_id: string
  hours: number
  attributes?: Record<string, string>
}

/** Load per hour of sport, by the session's declared level (frisbee: toss…major).
 *  Calibrated against lifting, where one working set scores 1: two hours of club
 *  play ≈ a 12-set gym session. Sports with no level field sit in the middle. */
const SPORT_LOAD_PER_HOUR: Record<string, number> = { toss: 2, casual: 4, club: 6, major: 8 }
const SPORT_LOAD_DEFAULT = 4

/** Load at or above which a day is unconditionally level 4 — roughly a very hard
 *  day: ~24 working sets, or 3h of major-level sport. Absolute on purpose: the
 *  1–3 cut points below are relative, but the top of the scale must never drift.
 *  Calibrated on the real backups (median day ≈ 12, p90 ≈ 17–21, max 48): at 24,
 *  5–9% of trained days earn a 4, so the top shade stays a genuine outlier. */
export const MAX_DAY_LOAD = 24

/** A day's training load: one point per working set, plus each sport session's
 *  hours weighted by its level. Continuous and ADDITIVE across sessions, so two
 *  casual games outrank one, and a lift after a game still moves the number.
 *  (The old score was `min(4, trainingTier + hardestSport)`, which pinned every
 *  hard day to the same 4 — no contrast left exactly where it mattered most.) */
export function dayLoad(daySets: number, sessions: Pick<CalendarSession, 'hours' | 'attributes'>[]): number {
  const sport = sessions.reduce((sum, s) => {
    const lvl = s.attributes?.level
    const perHour = (lvl && SPORT_LOAD_PER_HOUR[lvl]) || SPORT_LOAD_DEFAULT
    return sum + (s.hours ?? 0) * perHour
  }, 0)
  return daySets + sport
}

/** Cut points for levels 1|2 and 2|3: the 33rd/67th percentile of every ORDINARY
 *  training day in history (load > 0, below MAX_DAY_LOAD). Monster days are left
 *  out of the ranking rather than clamped into it — a handful of 40-set weekends
 *  would otherwise shift the distribution and re-shade months of past history.
 *  Too little history to rank meaningfully → thirds of the absolute scale. */
function levelCuts(loads: number[]): [number, number] {
  const ordinary = loads.filter((l) => l > 0 && l < MAX_DAY_LOAD).sort((a, b) => a - b)
  if (ordinary.length < 5) return [MAX_DAY_LOAD / 3, (MAX_DAY_LOAD * 2) / 3]
  const at = (p: number): number => ordinary[Math.min(ordinary.length - 1, Math.floor(p * ordinary.length))]
  return [at(1 / 3), at(2 / 3)]
}

function levelFor(load: number, [c1, c2]: [number, number]): number {
  if (load <= 0) return 0
  if (load >= MAX_DAY_LOAD) return 4
  return load <= c1 ? 1 : load <= c2 ? 2 : 3
}

export interface DayCell {
  date: string
  /** 0–4, or null for a date that hasn't happened yet — a future square is blank,
   *  not a rest day, which the old grid had no way to say. */
  level: number | null
  load: number
  strength: { part: BodyPart; sets: number }[] // one tag per body part, heaviest first
  sports: { sportId: string; hours: number }[]
  intimacy?: number                            // total count that day (undefined = none)
}

export interface CalendarMonth {
  month: string    // 'YYYY-MM'
  leading: number  // cells before day 1 (Monday = 0) — the length of `lead`
  days: DayCell[]
  /** The tail of the previous month that shares the first week, and the head of the
   *  next month that shares the last week. A calendar that blanks them hides real
   *  training: the Monday of a week that starts on the 30th is still a training day. */
  lead: DayCell[]
  trail: DayCell[]
}

/** Every 'YYYY-MM' from the earliest date through `today`, oldest → newest. */
function monthSpan(dates: string[], today: string): string[] {
  const first = dates.length ? dates.reduce((a, b) => (a < b ? a : b)).slice(0, 7) : today.slice(0, 7)
  const out: string[] = []
  const [y, m] = first.split('-').map(Number)
  for (let d = new Date(y, m - 1, 1); ; d.setMonth(d.getMonth() + 1)) {
    const key = isoOf(d).slice(0, 7)
    out.push(key)
    if (key >= today.slice(0, 7)) return out
  }
}

function isoOf(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Calendar-month grids of daily load, each day carrying the tags that earned it.
 *  Returns EVERY month from the first logged day through today (oldest → newest);
 *  month navigation is a window onto this array. Computing the whole span at once
 *  is what keeps the cut points — and therefore the shading of any given day —
 *  identical no matter which months are on screen. `months` overrides the span. */
export function intensityCalendar({
  entries, exById, setCountOf, sessions, intimacy = [], include, months, today,
}: {
  entries: WorkoutEntry[]
  exById: Record<string, Exercise>
  setCountOf: (entryId: string) => number
  sessions: CalendarSession[]
  intimacy?: OptionalTracker[]
  include?: { strength?: boolean; sport?: boolean }
  months?: string[]
  today?: string
}): CalendarMonth[] {
  const todayIso = today ?? isoOf(new Date())

  const strength: Record<string, Record<BodyPart, number>> = {}
  if (include?.strength !== false) {
    for (const e of entries) {
      const part = entryModule(e, exById[e.exercise_id])
      const sets = setCountOf(e.id)
      if (!part || !sets) continue
      const day = (strength[e.date] ??= {})
      day[part] = (day[part] ?? 0) + sets
    }
  }
  const sportByDate: Record<string, CalendarSession[]> = {}
  if (include?.sport !== false) for (const s of sessions) (sportByDate[s.date] ??= []).push(s)
  const intimByDate: Record<string, number> = {}
  for (const r of intimacy) intimByDate[r.date] = (intimByDate[r.date] ?? 0) + (r.count ?? 0)

  const loadOf = (date: string): number =>
    dayLoad(Object.values(strength[date] ?? {}).reduce((a, b) => a + b, 0), sportByDate[date] ?? [])

  const trained = new Set([...Object.keys(strength), ...Object.keys(sportByDate)])
  const cuts = levelCuts([...trained].map(loadOf))

  // A filtered-out category still defines the span — hiding sport shouldn't make
  // whole months vanish from the pager, it should just empty their squares.
  const span = months ?? monthSpan(
    [...entries.map((e) => e.date), ...sessions.map((s) => s.date)].filter((d) => d <= todayIso),
    todayIso,
  )

  const cell = (date: string): DayCell => {
    const load = loadOf(date)
    return {
      date,
      level: date > todayIso ? null : levelFor(load, cuts),
      load,
      strength: Object.entries(strength[date] ?? {})
        .map(([part, sets]) => ({ part, sets }))
        .sort((a, b) => b.sets - a.sets || a.part.localeCompare(b.part)),
      sports: (sportByDate[date] ?? []).map((s) => ({ sportId: s.sport_id, hours: s.hours })),
      intimacy: intimByDate[date] || undefined,
    }
  }

  return span.map((month) => {
    const [y, m] = month.split('-').map(Number)
    const total = new Date(y, m, 0).getDate()
    const days: DayCell[] = []
    for (let d = 1; d <= total; d++) days.push(cell(`${month}-${String(d).padStart(2, '0')}`))

    // Monday-first offset of the 1st, which is also how many days of the previous
    // month share that week.
    const leading = (new Date(y, m - 1, 1).getDay() + 6) % 7
    const lead: DayCell[] = []
    for (let i = leading; i > 0; i--) lead.push(cell(isoOf(new Date(y, m - 1, 1 - i))))

    // Fill out the last week with the start of the next month (0 when the month ends
    // on a Sunday).
    const trailing = (7 - ((leading + total) % 7)) % 7
    const trail: DayCell[] = []
    for (let i = 1; i <= trailing; i++) trail.push(cell(isoOf(new Date(y, m - 1, total + i))))

    return { month, leading, days, lead, trail }
  })
}

// ── year grid (overview mode) ────────────────────────────────
// The GitHub-contributions layout: 7 weekday rows × 53 week columns, one small
// square per day, colour = the SAME level the month calendar uses. It answers a
// different question from the month view — "have I been consistent, where are the
// gaps" — so it reads the already-computed CalendarMonth[] rather than recomputing,
// which guarantees a given day is shaded identically in both modes.
//
// Rows are Monday-first, matching the month calendar in this app (GitHub starts on
// Sunday; internal consistency wins over copying that detail).
export interface YearGrid {
  /** Week columns, oldest → newest. Each column is 7 slots (Mon…Sun); a slot is
   *  null when the day falls outside the requested range. */
  columns: (DayCell | null)[][]
  /** Month headers aligned to the columns they span, GitHub-style. */
  monthLabels: { month: string; span: number }[]
  /** Days with any load, and their summed load — the "N training days" line. */
  trainedDays: number
  totalLoad: number
}

const dayOfWeekMon0 = (iso: string): number => {
  const [y, m, d] = iso.split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}

const addDaysIso = (iso: string, n: number): string => {
  const [y, m, d] = iso.split('-').map(Number)
  return isoOf(new Date(y, m - 1, d + n))
}

/** Calendar years covered by the data, oldest → newest. */
export function yearsOf(months: CalendarMonth[]): number[] {
  const years = [...new Set(months.map((m) => Number(m.month.slice(0, 4))))]
  return years.sort((a, b) => a - b)
}

/**
 * Lay the days out as week columns. `year` picks a calendar year (Jan 1 – Dec 31);
 * omit it for GitHub's default — the rolling 53 weeks ending today.
 */
export function yearGrid(months: CalendarMonth[], { year, today }: { year?: number; today?: string } = {}): YearGrid {
  const todayIso = today ?? isoOf(new Date())
  const byDate = new Map<string, DayCell>()
  for (const m of months) for (const d of m.days) byDate.set(d.date, d)

  const last = year ? `${year}-12-31` : todayIso
  const first = year ? `${year}-01-01` : addDaysIso(todayIso, -7 * 52 - dayOfWeekMon0(todayIso))
  // Columns are whole weeks: pad back to the Monday on or before `first`.
  const firstMonday = addDaysIso(first, -dayOfWeekMon0(first))

  const columns: (DayCell | null)[][] = []
  let trainedDays = 0
  let totalLoad = 0
  for (let monday = firstMonday; monday <= last; monday = addDaysIso(monday, 7)) {
    const col: (DayCell | null)[] = []
    for (let i = 0; i < 7; i++) {
      const date = addDaysIso(monday, i)
      if (date < first || date > last) { col.push(null); continue }
      const cell = byDate.get(date) ?? { date, level: date > todayIso ? null : 0, load: 0, strength: [], sports: [] }
      if (cell.load > 0) { trainedDays++; totalLoad += cell.load }
      col.push(cell)
    }
    columns.push(col)
  }

  // A month owns the columns whose Monday falls inside it. Groups shorter than two
  // columns get no label — GitHub drops those too rather than crowd the header.
  const monthLabels: { month: string; span: number }[] = []
  columns.forEach((_col, i) => {
    const monday = addDaysIso(firstMonday, i * 7)
    const month = monday.slice(0, 7)
    const prev = monthLabels[monthLabels.length - 1]
    if (prev && prev.month === month) prev.span++
    else monthLabels.push({ month, span: 1 })
  })

  return { columns, monthLabels, trainedDays, totalLoad }
}
