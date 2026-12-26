// The set rows of a planned exercise. Every row has one set of numbers, editable at any
// time; ticking it logs the set, unticking takes it back out.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useTranslation } from 'react-i18next'
import type { NewSetInput } from '../../db'
import type { Exercise, ExerciseSet, PlannedSet } from '../../supabase/types'
import { parseNote, type TranslationTarget } from '../../translation'
import { CardioInputs, SetTypeInputs, SetValueInputs } from '../log/SetEditor'
import { draftsToSetInputs, setToDraft, type SetDraft } from '../log/util'
import { emptyTarget, rowStates, type PlanTarget, type RowState } from './plan'

const PLAIN = parseNote('')

function toTarget(d: SetDraft, ex: Exercise): { target: PlanTarget; input: NewSetInput | null } {
  const input = draftsToSetInputs([d], ex.measure_type, PLAIN, ex.duration_hm)[0] ?? null
  return {
    input,
    target: {
      ...emptyTarget(), set_type: d.set_type, per_side: d.per_side,
      ...(input ? { weight: input.weight ?? null, reps: input.reps ?? null, duration_sec: input.duration_sec ?? null, sub_sets: input.sub_sets ?? [] } : {}),
    },
  }
}

export interface PlanSetsActions {
  // `matches` tells whether a stored row still holds the numbers this screen shows; rows
  // are found by position until the plan is stored, so a write must check before touching one.
  onEdit: (row: number, t: PlanTarget, matches: Matches) => Promise<void>
  onEditLogged: (setId: string, patch: Partial<NewSetInput>) => Promise<void>
  onTick: (row: number, matches: Matches) => Promise<void>
  onUntick: (setId: string) => Promise<void>
  onAdd: (t: PlanTarget) => Promise<void>
  onRemove: (row: number, matches: Matches) => Promise<void>
}
type Matches = (stored: PlannedSet) => boolean

/** Save whatever is still being typed. Called when the modal closes: a tapped button
 *  doesn't blur the input everywhere (Safari), so blur alone would lose the edit. */
export interface PlanSetsHandle { flush: () => Promise<void> }
interface RowHandle { commit: () => Promise<void>; target: () => PlanTarget; matches: Matches }

export function PlanSets({ ref, lang, ex, planned, logged, actions }: {
  ref?: Ref<PlanSetsHandle>
  lang: TranslationTarget
  ex: Exercise
  planned: PlannedSet[]
  logged: ExerciseSet[]
  actions: PlanSetsActions
}) {
  const { t } = useTranslation()
  const states = rowStates(planned, logged)
  const ids = new Set(planned.map((p) => p.id))
  const separate = logged.filter((s) => !s.planned_set_id || !ids.has(s.planned_set_id)).length

  const rows = useRef(new Map<number, RowHandle>())
  const busy = useRef(false)
  const [generation, setGeneration] = useState(0) // bumped when rows shift, so drafts don't slide along

  async function flush(except?: number) {
    for (const [i, row] of [...rows.current]) if (i !== except) await row.commit()
  }
  useImperativeHandle(ref, () => ({ flush: () => flush() }))
  useEffect(() => {
    // Locking the phone mid-edit never blurs the input either.
    const onHide = () => { if (document.visibilityState === 'hidden') void flush() }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  /** One structural change at a time: a second tap would hit the row that moved up. */
  async function restructure(fn: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    try { await fn() } finally { busy.current = false }
  }
  const add = () => restructure(async () => {
    const target = rows.current.get(planned.length - 1)?.target() ?? emptyTarget()
    await flush()
    await actions.onAdd(target)
  })
  const remove = (i: number) => restructure(async () => {
    const row = rows.current.get(i)
    if (!row) return
    await flush(i)
    await actions.onRemove(i, row.matches)
    setGeneration((g) => g + 1)
  })

  return (
    <div className="log-sets">
      {separate > 0 && <p className="plan-separate">{t('plan.separate', { count: separate })}</p>}
      {planned.map((p, i) => (
        <PlanRow key={`${generation}-${i}`} rows={rows.current} onRemove={() => void remove(i)} index={i} lang={lang} ex={ex} state={states[i]} planned={p}
          logged={logged.find((s) => s.planned_set_id === p.id)} removable={planned.length > 1} actions={actions} />
      ))}
      <button type="button" className="th-btn-ghost log-addset" onClick={() => void add()}>{t('plan.addSet')}</button>
    </div>
  )
}

function PlanRow({ rows, onRemove, index, lang, ex, state, planned, logged, removable, actions }: {
  rows: Map<number, RowHandle>
  onRemove: () => void
  index: number
  lang: TranslationTarget
  ex: Exercise
  state: RowState
  planned: PlannedSet
  logged: ExerciseSet | undefined
  removable: boolean
  actions: PlanSetsActions
}) {
  const { t } = useTranslation()
  const storedDraft = setToDraft((logged ?? planned) as ExerciseSet, ex.duration_hm)
  const storedKey = JSON.stringify(storedDraft)
  const [draft, setDraft] = useState(storedDraft)
  const [showNote, setShowNote] = useState(false)
  const committed = useRef(storedKey)
  const [busy, setBusy] = useState(false)

  // Stored numbers changed (tick, undo, another row removed): show them.
  useEffect(() => {
    committed.current = storedKey
    setDraft(JSON.parse(storedKey) as SetDraft)
  }, [storedKey])

  const { input } = toTarget(draft, ex)
  // Compared as this screen would display them, so rounding in the inputs can't differ.
  const shown = (d: SetDraft) => JSON.stringify(toTarget(d, ex).target)
  const matchesDraft = (d: SetDraft): Matches => (p) => shown(setToDraft(p as unknown as ExerciseSet, ex.duration_hm)) === shown(d)

  async function commit(next: SetDraft = draft) {
    const key = JSON.stringify(next)
    if (key === committed.current) return
    const { target: tgt, input: inp } = toTarget(next, ex)
    if (logged) {
      if (!inp) { setDraft(storedDraft); return } // a logged set can't be blank — untick it instead
      committed.current = key
      await actions.onEditLogged(logged.id, {
        ...tgt, note: next.note.trim(), distance: inp.distance ?? null, calories: inp.calories ?? null, bpm: inp.bpm ?? null,
      })
    } else {
      const before = JSON.parse(committed.current) as SetDraft
      committed.current = key
      await actions.onEdit(index, tgt, matchesDraft(before))
    }
  }
  useEffect(() => {
    rows.set(index, { commit: () => commit(), target: () => toTarget(draft, ex).target, matches: matchesDraft(JSON.parse(committed.current) as SetDraft) })
    return () => { rows.delete(index) }
  })
  /** Selects and checkboxes are complete the moment they change; text waits for blur. */
  function changeNow(patch: Partial<SetDraft>) {
    const next = { ...draft, ...patch }
    setDraft(next)
    void commit(next)
  }
  async function toggle() {
    if (busy) return
    setBusy(true)
    try {
      await commit() // Safari doesn't move focus to a tapped button, so blur may not have run
      if (logged) await actions.onUntick(logged.id)
      else await actions.onTick(index, matchesDraft(draft))
    } finally {
      setBusy(false)
    }
  }

  const done = state === 'done'
  const cardio = ex.body_parts.includes('cardio')
  return (
    <div
      className={`plan-row is-${state}`}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) void commit() }}
    >
      <span className="log-set-idx">{index + 1}</span>
      <div className="plan-row-body">
        <SetValueInputs lang={lang} measureType={ex.measure_type} durationHm={ex.duration_hm} set={draft} onChange={(subs) => setDraft({ ...draft, subs })} />
        {state !== 'planned' && (
          <div className="plan-row-meta">
            <SetTypeInputs lang={lang} measureType={ex.measure_type} set={draft} onChange={changeNow} />
            {done && !showNote && !draft.note && <button type="button" className="hist-link" onClick={() => setShowNote(true)}>{t('plan.note')}</button>}
          </div>
        )}
        {done && cardio && <CardioInputs lang={lang} set={draft} onChange={(p) => setDraft({ ...draft, ...p })} />}
        {done && (showNote || draft.note) && (
          <input className="th-input log-set-note" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder={t('plan.notePlaceholder')} />
        )}
      </div>
      {state === 'planned' && <span className="plan-tag">{t('plan.tag')}</span>}
      {!done && removable && (
        <button type="button" className="plan-row-del" onClick={onRemove} aria-label={t('plan.removeSet')}>×</button>
      )}
      <button type="button" role="checkbox" aria-checked={done} aria-label={t('plan.tick', { n: index + 1 })} className="plan-check"
        disabled={busy || (!done && !input)}
        onClick={() => void toggle()}>
        <span>{done ? '✓' : ''}</span>
      </button>
    </div>
  )
}
