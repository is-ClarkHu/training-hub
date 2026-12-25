// Per-set inputs driven by the exercise's measure_type (SPEC §6). Each SET is its
// own record with its own type + note. A set can hold multiple SUB-SETS (superset /
// dropset): e.g. one set = 25×13 + 20×13. "+ 子组" adds a sub-set inside a set.
import type { MeasureType, SetType } from '../../supabase/types'
import type { TranslationTarget } from '../../translation'
import { emptySet, emptySub, maskTime, type SetDraft, type SubDraft } from './util'

const SET_TYPES: SetType[] = ['normal', 'warmup', 'superset', 'dropset']
const TYPE_LABEL: Record<SetType, { zh: string; en: string }> = {
  normal: { zh: '常规', en: 'normal' },
  warmup: { zh: '热身', en: 'warmup' },
  dropset: { zh: '递减', en: 'dropset' },
  superset: { zh: '超级组', en: 'superset' },
}

/** Set type + per-side. Shared by the Log form and the daily plan's rows. */
export function SetTypeInputs({ lang, measureType, set, onChange }: {
  lang: TranslationTarget
  measureType: MeasureType
  set: SetDraft
  onChange: (patch: Partial<SetDraft>) => void
}) {
  return (
    <>
      <select className="th-input log-settype" value={set.set_type} onChange={(e) => onChange({ set_type: e.target.value as SetType })} aria-label="set type">
        {SET_TYPES.map((t) => (<option key={t} value={t}>{TYPE_LABEL[t][lang]}</option>))}
      </select>
      {measureType !== 'duration' && (
        <label className="log-perside">
          <input type="checkbox" checked={set.per_side} onChange={(e) => onChange({ per_side: e.target.checked })} />
          {lang === 'zh' ? '每侧' : 'per side'}
        </label>
      )}
    </>
  )
}

/** The numbers of one set: weight × reps, reps or time, with sub-sets when it has them. */
export function SetValueInputs({ lang, measureType, durationHm = false, set, onChange }: {
  lang: TranslationTarget
  measureType: MeasureType
  durationHm?: boolean
  set: SetDraft
  onChange: (subs: SubDraft[]) => void
}) {
  const isMulti = set.set_type === 'superset' || set.set_type === 'dropset'
  const updateSub = (i: number, patch: Partial<SubDraft>) => onChange(set.subs.map((sub, j) => (j === i ? { ...sub, ...patch } : sub)))
  return (
    <>
      {set.subs.map((sub, subi) => (
        <div key={subi} className="log-sub">
          {isMulti && <span className="log-sub-idx">{subi + 1}</span>}
          {measureType === 'weight_reps' && (
            <>
              <input className="th-input log-num" inputMode="decimal" value={sub.weight}
                onChange={(e) => updateSub(subi, { weight: e.target.value })} placeholder="lb" aria-label="weight" />
              <span className="log-x">×</span>
              <input className="th-input log-num" inputMode="numeric" value={sub.reps}
                onChange={(e) => updateSub(subi, { reps: e.target.value })} placeholder={lang === 'zh' ? '次' : 'reps'} aria-label="reps" />
            </>
          )}
          {measureType === 'reps_only' && (
            <input className="th-input log-num" inputMode="numeric" value={sub.reps}
              onChange={(e) => updateSub(subi, { reps: e.target.value })} placeholder={lang === 'zh' ? '次' : 'reps'} aria-label="reps" />
          )}
          {measureType === 'duration' && (
            <input className="th-input log-num" inputMode="numeric" value={sub.duration}
              onChange={(e) => updateSub(subi, { duration: maskTime(e.target.value) })} placeholder={durationHm ? 'hh:mm' : 'mm:ss'} aria-label="duration" />
          )}
          {isMulti && set.subs.length > 1 && (
            <button type="button" className="log-sub-del" onClick={() => onChange(set.subs.filter((_, j) => j !== subi))} aria-label="remove sub-set">×</button>
          )}
        </div>
      ))}
      {isMulti && (
        <button type="button" className="th-btn-ghost log-addsub" onClick={() => onChange([...set.subs, emptySub()])}>
          {lang === 'zh' ? '+ 子组' : '+ sub-set'}
        </button>
      )}
    </>
  )
}

/** Optional distance / calories / heart rate. */
export function CardioInputs({ lang, set, onChange }: { lang: TranslationTarget; set: SetDraft; onChange: (patch: Partial<SetDraft>) => void }) {
  return (
    <div className="log-cardio">
      <input className="th-input log-num" inputMode="decimal" value={set.distance}
        onChange={(e) => onChange({ distance: e.target.value })} placeholder={lang === 'zh' ? '距离mi' : 'dist mi'} aria-label="distance" />
      <input className="th-input log-num" inputMode="numeric" value={set.calories}
        onChange={(e) => onChange({ calories: e.target.value })} placeholder={lang === 'zh' ? '卡路里' : 'kcal'} aria-label="calories" />
      <input className="th-input log-num" inputMode="numeric" value={set.bpm}
        onChange={(e) => onChange({ bpm: e.target.value })} placeholder={lang === 'zh' ? '心率bpm' : 'bpm'} aria-label="heart rate" />
    </div>
  )
}

export function SetEditor({
  lang,
  measureType,
  durationHm = false,
  cardio = false,
  sets,
  onChange,
}: {
  lang: TranslationTarget
  measureType: MeasureType
  durationHm?: boolean
  cardio?: boolean            // show optional distance / calories / bpm inputs
  sets: SetDraft[]
  onChange: (sets: SetDraft[]) => void
}) {
  function update(i: number, patch: Partial<SetDraft>) {
    onChange(sets.map((s, idx) => (idx === i ? { ...s, ...patch } : s)))
  }
  function removeSet(i: number) {
    onChange(sets.length > 1 ? sets.filter((_, idx) => idx !== i) : sets)
  }

  return (
    <div className="log-sets">
      {sets.map((s, i) => {
        return (
          <div key={i} className="log-set-block">
            <div className="log-set-top">
              <span className="log-set-idx">{i + 1}</span>
              <SetTypeInputs lang={lang} measureType={measureType} set={s} onChange={(p) => update(i, p)} />
              <button type="button" className="log-set-del" onClick={() => removeSet(i)} aria-label="remove set" disabled={sets.length === 1}>×</button>
            </div>

            <SetValueInputs lang={lang} measureType={measureType} durationHm={durationHm} set={s} onChange={(subs) => update(i, { subs })} />

            {cardio && <CardioInputs lang={lang} set={s} onChange={(p) => update(i, p)} />}

            <input className="th-input log-set-note" value={s.note} onChange={(e) => update(i, { note: e.target.value })}
              placeholder={lang === 'zh' ? '本组笔记(如 力竭)' : 'set note (e.g. to failure)'} />
          </div>
        )
      })}

      <button type="button" className="th-btn-ghost log-addset" onClick={() => onChange([...sets, { ...emptySet(), per_side: sets[sets.length - 1]?.per_side ?? false }])}>
        {lang === 'zh' ? '+ 加一组' : '+ add set'}
      </button>
    </div>
  )
}
