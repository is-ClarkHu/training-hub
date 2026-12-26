import type { NewSetInput } from '../../db'
import type { ParsedNote, TranslationTarget } from '../../translation'
import type { BodyPart, Exercise, ExerciseSet, MeasureType, SetType, SubSet, WorkoutEntry } from '../../supabase/types'

/** One sub-set's editable strings (weight×reps or duration). */
export interface SubDraft {
  weight: string
  reps: string
  duration: string // 'mm:ss' or seconds
}
export const emptySub = (): SubDraft => ({ weight: '', reps: '', duration: '' })

/** One editable SET in the Log form. `subs` has 1 row for a normal set, 2+ for a
 *  superset/dropset (each sub-set its own weight×reps). `distance`/`calories`/`bpm`
 *  are optional cardio metrics (duration exercises only). */
export interface SetDraft {
  subs: SubDraft[]
  per_side: boolean
  set_type: SetType
  note: string
  distance: string
  calories: string
  bpm: string
  planned_set_id?: string | null // carried through edits so a ticked plan row stays ticked
}

export const emptySet = (): SetDraft => ({ subs: [emptySub()], per_side: false, set_type: 'normal', note: '', distance: '', calories: '', bpm: '' })

export function exerciseName(ex: Exercise, lang: TranslationTarget): string {
  const primary = lang === 'zh' ? ex.name_zh : ex.name_en
  return primary || ex.name_zh || ex.name_en // fall back only if a name is genuinely missing
}

// Activity kinds — colour the History dot + Dashboard breakdown. `gym` = weighted
// (健身房), `bodyweight` = 徒手/home, `sport` = a logged sport session.
export type ActivityKind = 'gym' | 'bodyweight' | 'sport'
export const ACTIVITY_COLORS: Record<ActivityKind, string> = {
  gym: '#8ab4f8',
  bodyweight: '#7dd3a0',
  sport: '#f5b544',
}
export const ACTIVITY_LABEL: Record<ActivityKind, { zh: string; en: string }> = {
  gym: { zh: '健身房', en: 'Gym' },
  bodyweight: { zh: '徒手健身', en: 'Bodyweight' },
  sport: { zh: '运动', en: 'Sport' },
}
export const SET_TYPE_LABEL: Record<SetType, { zh: string; en: string }> = {
  normal: { zh: '常规', en: 'normal' },
  warmup: { zh: '热身', en: 'warmup' },
  dropset: { zh: '递减', en: 'dropset' },
  superset: { zh: '超级组', en: 'superset' },
}

/** Gym vs bodyweight for a strength exercise (explicit flag, else inferred from
 *  measure type — only weight_reps defaults to gym). */
export function exerciseKind(ex: Exercise): 'gym' | 'bodyweight' {
  if (ex.bodyweight != null) return ex.bodyweight ? 'bodyweight' : 'gym'
  return ex.measure_type === 'weight_reps' ? 'gym' : 'bodyweight'
}

const MEASURE_ORDER: Record<MeasureType, number> = { weight_reps: 0, reps_only: 1, duration: 2 }

function nameKey(ex: Exercise, lang: TranslationTarget): string {
  return exerciseName(ex, lang)
    .toLowerCase()
    .replace(/[()（）\[\]【】,，·/\\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Stable exercise ordering for pickers/managers: category → measure type → name. */
export function sortExercises(
  items: Exercise[],
  lang: TranslationTarget,
  categoryOrder: BodyPart[] = [],
): Exercise[] {
  const catRank = new Map(categoryOrder.map((k, i) => [k, i]))
  const collator = new Intl.Collator(lang === 'zh' ? 'zh-Hans-CN' : 'en', { numeric: true, sensitivity: 'base' })
  return [...items].sort((a, b) => {
    const ac = Math.min(...a.body_parts.map((bp) => catRank.get(bp) ?? 999))
    const bc = Math.min(...b.body_parts.map((bp) => catRank.get(bp) ?? 999))
    if (ac !== bc) return ac - bc
    const am = MEASURE_ORDER[a.measure_type]
    const bm = MEASURE_ORDER[b.measure_type]
    if (am !== bm) return am - bm
    return collator.compare(nameKey(a, lang), nameKey(b, lang))
  })
}

/** Insert the ':' automatically while typing: digits only, last two = the small
 *  unit. "130" → "1:30", "1305" → "13:05". Unit-agnostic (works for mm:ss & hh:mm). */
export function maskTime(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 6)
  if (d.length <= 2) return d
  return `${d.slice(0, -2)}:${d.slice(-2)}`
}

/** Same idea as maskTime, for a sport session's h:mm. Capped at 4 digits because
 *  nobody logs a 1000-hour session, and a stray keypress shouldn't silently become
 *  one. Typing 130 gives '1:30'; the colon is never typed by hand. */
export function maskHours(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 4)
  if (d.length <= 2) return d
  return `${d.slice(0, -2)}:${d.slice(-2)}`
}

/** Parse 'a:b' (or bare) → total seconds. hm=false → mm:ss; hm=true → hh:mm.
 *  A bare number is seconds (mm:ss) or minutes (hh:mm). '' → null. */
export function parseDuration(text: string, hm = false): number | null {
  const t = text.trim()
  if (!t) return null
  if (t.includes(':')) {
    const [a, b] = t.split(':')
    const big = parseInt(a, 10) || 0
    const small = parseInt(b, 10) || 0
    return hm ? big * 3600 + small * 60 : big * 60 + small
  }
  const n = parseInt(t, 10)
  if (Number.isNaN(n)) return null
  return hm ? n * 60 : n
}

export function formatDuration(sec: number, hm = false): string {
  if (hm) {
    const h = Math.floor(sec / 3600)
    const m = Math.round((sec % 3600) / 60)
    return `${h}:${String(m).padStart(2, '0')}`
  }
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Parse 'h:mm' or 'h.h' or bare hours → decimal hours; '' → null. */
export function parseHours(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  if (t.includes(':')) {
    const [h, m] = t.split(':')
    const hh = parseInt(h, 10) || 0
    const mm = parseInt(m, 10) || 0
    return hh + mm / 60
  }
  const n = Number(t)
  return Number.isNaN(n) ? null : n
}

/** Decimal hours → 'h:mm'. */
export function formatHours(hours: number): string {
  const h = Math.floor(hours)
  const m = Math.round((hours - h) * 60)
  return `${h}:${String(m).padStart(2, '0')}`
}

export function toNumber(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const n = Number(t)
  return Number.isNaN(n) ? null : n
}

export function toInt(text: string): number | null {
  const t = text.trim()
  if (!t) return null
  const n = parseInt(t, 10)
  return Number.isNaN(n) ? null : n
}

/** Parse one sub-draft → {weight,reps,duration_sec} for the given measure type,
 *  or null if it's empty. */
function subToValues(d: SubDraft, mt: MeasureType, hm = false): SubSet | null {
  if (mt === 'weight_reps') {
    const w = toNumber(d.weight)
    const r = toInt(d.reps)
    if (w === null && r === null) return null
    return { weight: w, reps: r, duration_sec: null }
  }
  if (mt === 'reps_only') {
    const r = toInt(d.reps)
    if (r === null) return null
    return { weight: null, reps: r, duration_sec: null }
  }
  const s = parseDuration(d.duration, hm)
  if (s === null) return null
  return { weight: null, reps: null, duration_sec: s }
}

/** Convert editable drafts → set rows. Each draft becomes ONE set; its extra
 *  sub-sets ride in `sub_sets`. Note semantics (§5.3) still apply per set. */
export function draftsToSetInputs(
  sets: SetDraft[],
  mt: MeasureType,
  parsed: ParsedNote,
  hm = false,
): NewSetInput[] {
  const globalType: SetType = parsed.warmup ? 'warmup' : 'normal'
  const out: NewSetInput[] = []
  for (const d of sets) {
    const vals = d.subs.map((s) => subToValues(s, mt, hm)).filter((v): v is SubSet => v !== null)
    if (vals.length === 0) continue
    const [primary, ...rest] = vals
    const perSide = d.per_side || (parsed.perSide && mt !== 'duration')
    out.push({
      weight: primary.weight,
      reps: primary.reps,
      duration_sec: primary.duration_sec,
      per_side: perSide,
      sub_sets: rest,
      set_type: d.set_type !== 'normal' ? d.set_type : globalType,
      ...(d.note.trim() ? { note: d.note.trim() } : {}),
      // Optional cardio metrics — saved whenever the user entered any (the SetEditor
      // only shows these inputs for cardio exercises).
      ...(d.distance || d.calories || d.bpm ? { distance: toNumber(d.distance), calories: toNumber(d.calories), bpm: toNumber(d.bpm) } : {}),
      ...(d.planned_set_id ? { planned_set_id: d.planned_set_id } : {}),
    })
  }
  return out
}

/** Existing set row → editable draft (for History edit mode). */
export function setToDraft(s: ExerciseSet, hm = false): SetDraft {
  const primary: SubDraft = {
    weight: s.weight != null ? String(s.weight) : '',
    reps: s.reps != null ? String(s.reps) : '',
    duration: s.duration_sec != null ? formatDuration(s.duration_sec, hm) : '',
  }
  const rest: SubDraft[] = (s.sub_sets ?? []).map((ss) => ({
    weight: ss.weight != null ? String(ss.weight) : '',
    reps: ss.reps != null ? String(ss.reps) : '',
    duration: ss.duration_sec != null ? formatDuration(ss.duration_sec, hm) : '',
  }))
  return {
    subs: [primary, ...rest], per_side: s.per_side, set_type: s.set_type, note: s.note ?? '',
    distance: s.distance != null ? String(s.distance) : '',
    calories: s.calories != null ? String(s.calories) : '',
    bpm: s.bpm != null ? String(s.bpm) : '',
    ...(s.planned_set_id ? { planned_set_id: s.planned_set_id } : {}),
  }
}

/** The primary (grouping) category of an exercise — its first body_part. Single
 *  source for "主分类" so History mode-2 and any future grouping agree. */
export function primaryCategory(ex: Exercise): BodyPart | null {
  return ex.body_parts[0] ?? null
}

/**
 * Whether an exercise still misses a language — the honest source for the "待翻译"
 * badge. The stored `needs_translation` flag is a DEAD scalar: every writer sets it
 * exactly when a name is blank, but nothing used to clear it, so a legacy-imported
 * movement stayed flagged forever no matter how many times you translated it.
 * `updateExercise` now keeps the stored flag in step; this is what the UI reads.
 */
export function exerciseNeedsTranslation(ex: Exercise | undefined | null): boolean {
  if (!ex) return false
  return !ex.name_zh?.trim() || !ex.name_en?.trim()
}

/** The muscle group an entry files under for History grouping/labels. Honours the
 *  per-occurrence `module_part` override ONLY when it's actually one of the exercise's
 *  own body parts; a stale/contradictory override (e.g. a legacy 'chest' left on a
 *  legs-only lift by pre-M2M code) is ignored and the exercise's primary category wins.
 *  Single source so grouped view, circuit labels, export, and the chip picker agree. */
export function entryModule(entry: Pick<WorkoutEntry, 'module_part'>, ex: Exercise | undefined): BodyPart | null {
  if (ex && entry.module_part && ex.body_parts.includes(entry.module_part)) return entry.module_part
  return ex ? primaryCategory(ex) : null
}

/** Legacy notes migrated from the old sheet sometimes carry a leading weight-unit
 *  token (e.g. "lb；4组递减超级组", or a bare "lb" with no note). The unit already
 *  shows inline with each set, so strip that redundant prefix for display:
 *  "lb；4组递减超级组" → "4组递减超级组"; "lb 3组" → "3组"; "lb" → "".
 *  Only strips when the unit stands alone (end of string) or is followed by a
 *  separator / space — so a glued word like "lb不够" is left untouched. */
export function displayNote(noteRaw: string): string {
  return noteRaw.replace(/^\s*(lbs?|kgs?|磅|公斤)(\s*[；;：:·]\s*|\s+|\s*$)/i, '').trim()
}

// Weight is always in lb (the app is lb-only — see the SetEditor placeholder). If a
// unit field is ever added, thread it through here instead of the constant.
const WEIGHT_UNIT = 'lb'

/** One sub-set, unit-aware and localized:
 *  weight_reps → "25lb 13个" / "25lb ×13"   (zh / en)
 *  reps_only   → "13个" / "×13"
 *  duration    → "1:30" (unchanged). */
export function formatSubSet(
  v: { weight: number | null; reps: number | null; duration_sec: number | null },
  mt: MeasureType,
  lang: TranslationTarget,
  hm = false,
): string {
  if (mt === 'duration') return v.duration_sec != null ? formatDuration(v.duration_sec, hm) : '–'
  const reps = v.reps != null ? (lang === 'zh' ? `${v.reps}个` : `×${v.reps}`) : lang === 'zh' ? '?个' : '×?'
  if (mt === 'reps_only') return reps
  const w = v.weight != null ? `${v.weight}${WEIGHT_UNIT}` : ''
  return w ? `${w} ${reps}` : reps
}

/** Optional cardio metrics suffix, e.g. " · 5.2mi · 320kcal · 145bpm". */
export function formatMetrics(s: { distance?: number | null; calories?: number | null; bpm?: number | null }): string {
  const bits: string[] = []
  if (s.distance != null) bits.push(`${s.distance}mi`)
  if (s.calories != null) bits.push(`${s.calories}kcal`)
  if (s.bpm != null) bits.push(`${s.bpm}bpm`)
  return bits.length ? ' · ' + bits.join(' · ') : ''
}

/** One-line summary of a set — sub-sets joined by ' / ' (e.g. "25lb 13个 / 20lb 13个"),
 *  with a localized per-side suffix and any cardio metrics. */
export function formatSetLine(s: ExerciseSet, mt: MeasureType, lang: TranslationTarget, hm = false): string {
  const parts = [formatSubSet(s, mt, lang, hm), ...(s.sub_sets ?? []).map((v) => formatSubSet(v, mt, lang, hm))]
  return parts.join(' / ') + (s.per_side ? (lang === 'zh' ? '/侧' : '/side') : '') + formatMetrics(s)
}

type SubValue = { weight: number | null; reps: number | null; duration_sec: number | null }

/** A single logged day of an exercise. */
export interface ExerciseDay {
  date: string
  sets: ExerciseSet[]
}

export interface ExerciseSummary {
  /** The all-time best single (sub-)set + the day it happened. */
  best: { weight: number | null; reps: number | null; duration_sec: number | null; perSide: boolean; date: string } | null
  /** The most recent day strictly BEFORE `beforeDate` this exercise was done. */
  last: ExerciseDay | null
}

/**
 * Personal best + last session for an exercise, from its logged history.
 *
 * The "best" ranks by the exercise's own metric: duration → longest; reps_only →
 * most reps; weight_reps → heaviest × reps. For an ASSISTED movement (assisted
 * pull-up/dip, `ex.assisted`) LESS weight is harder, so weight sorts the other way —
 * the least assistance wins. Ties break on reps. Dropset sub-sets are considered too,
 * so a heavy top of a dropset can hold the record.
 */
export function exerciseSummary(
  history: ExerciseDay[],
  mt: MeasureType,
  assisted: boolean,
  beforeDate: string,
): ExerciseSummary {
  const empty = (v: SubValue): boolean =>
    mt === 'duration' ? v.duration_sec == null : mt === 'reps_only' ? v.reps == null : v.weight == null && v.reps == null
  // is `a` a strictly better record than `b`?
  const better = (a: SubValue, b: SubValue): boolean => {
    if (mt === 'duration') return (a.duration_sec ?? -1) > (b.duration_sec ?? -1)
    if (mt === 'reps_only') return (a.reps ?? -1) > (b.reps ?? -1)
    const wa = a.weight, wb = b.weight
    if (wa == null && wb == null) return (a.reps ?? -1) > (b.reps ?? -1)
    if (wa == null) return false
    if (wb == null) return true
    if (wa !== wb) return assisted ? wa < wb : wa > wb
    return (a.reps ?? -1) > (b.reps ?? -1)
  }

  let best: ExerciseSummary['best'] = null
  for (const day of history) {
    for (const s of day.sets) {
      const subs: SubValue[] = [{ weight: s.weight, reps: s.reps, duration_sec: s.duration_sec }, ...(s.sub_sets ?? [])]
      for (const sub of subs) {
        if (empty(sub)) continue
        if (!best || better(sub, best)) best = { ...sub, perSide: s.per_side, date: day.date }
      }
    }
  }

  const prior = history.filter((d) => d.date < beforeDate && d.sets.length > 0)
  let last: ExerciseDay | null = null
  if (prior.length > 0) {
    const maxDate = prior.reduce((m, d) => (d.date > m ? d.date : m), prior[0].date)
    const sets = prior.filter((d) => d.date === maxDate).flatMap((d) => d.sets).sort((a, b) => a.set_index - b.set_index)
    last = { date: maxDate, sets }
  }
  return { best, last }
}
