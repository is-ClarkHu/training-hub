// "Today's plan" on the Log screen: one row per exercise with its target and progress.
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PlanSeed } from '../../db'
import type { Exercise, ExerciseSet } from '../../supabase/types'
import type { TranslationTarget } from '../../translation'
import { exerciseName } from '../log/util'
import { formatTarget, itemProgress, withLogged, type PlanTarget, type PlanView } from './plan'
import './plan.css'

const R = 9
const CIRC = 2 * Math.PI * R

function Ring({ done, total, state }: ReturnType<typeof itemProgress>) {
  const part = total > 0 ? Math.min(1, done / total) : 0
  return (
    <svg className={`plan-ring is-${state}`} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <circle className="plan-ring-track" cx="12" cy="12" r={R} />
      {state !== 'todo' && <circle className="plan-ring-fill" cx="12" cy="12" r={R} strokeDasharray={`${part * CIRC} ${CIRC}`} transform="rotate(-90 12 12)" />}
      {state === 'done' && <path className="plan-ring-check" d="M8 12.2l2.8 2.8L16 9.6" />}
    </svg>
  )
}

export function PlanList({ lang, items, suggestions, exercises, loggedSets, readOnly, onOpen, onAdd, onReorder, onRemove, onClear }: {
  lang: TranslationTarget
  items: PlanView[]
  suggestions: PlanSeed[]
  exercises: Exercise[]
  loggedSets: (exerciseId: string) => ExerciseSet[]
  readOnly: boolean
  onOpen: (ex: Exercise) => void
  onAdd: () => void
  onReorder: (exerciseIds: string[]) => void
  onRemove: (exerciseId: string) => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  const rows = [
    ...items.map((p) => ({ exId: p.item.exercise_id, targets: withLogged(p.sets, loggedSets(p.item.exercise_id)), suggested: false })),
    ...suggestions.map((s) => ({ exId: s.exercise_id, targets: s.targets as PlanTarget[], suggested: true })),
  ].flatMap((r) => {
    const ex = exercises.find((e) => e.id === r.exId)
    return ex ? [{ ...r, ex, progress: itemProgress(r.targets.length, loggedSets(r.exId).length) }] : []
  })
  // Once a plan is stored the total is about that plan; suggestions below it don't count.
  const counted = items.length > 0 ? rows.filter((r) => !r.suggested) : rows
  const total = counted.reduce((n, r) => n + r.progress.total, 0)
  const done = counted.reduce((n, r) => n + Math.min(r.progress.done, r.progress.total), 0)
  const edit = editing && !readOnly && rows.length > 0

  function move(i: number, by: number) {
    const ids = rows.map((r) => r.exId)
    ;[ids[i], ids[i + by]] = [ids[i + by], ids[i]]
    onReorder(ids)
  }

  return (
    <section className="plan" aria-label={t('plan.title')}>
      <div className="plan-head">
        <span className="log-group-label">{t('plan.title')}</span>
        {total > 0 && <span className="plan-total">{t('plan.sets', { done, total })}</span>}
        {!readOnly && (
          <span className="plan-actions">
            {edit && items.length > 0 && <button type="button" className="hist-link danger" onClick={() => { setEditing(false); onClear() }}>{t('plan.clear')}</button>}
            {rows.length > 0 && <button type="button" className="hist-link" onClick={() => setEditing(!editing)}>{edit ? t('plan.done') : t('plan.edit')}</button>}
            {!edit && <button type="button" className="hist-link" onClick={onAdd}>{t('plan.addExercise')}</button>}
          </span>
        )}
      </div>
      {rows.length > 0 && (
        <ul className="plan-list">
          {rows.map((r, i) => (
            <li key={r.exId} className={`plan-item is-${r.progress.state} ${r.suggested ? 'is-suggested' : ''}`}>
              <button type="button" className="plan-open" onClick={() => onOpen(r.ex)} disabled={readOnly || edit}>
                <Ring {...r.progress} />
                <span className="plan-name">{exerciseName(r.ex, lang)}</span>
                {!edit && <span className="plan-target">{formatTarget(r.targets, r.ex.measure_type, r.ex.duration_hm)}</span>}
                {!edit && <span className="plan-count">{r.progress.done}/{r.progress.total}</span>}
              </button>
              {edit && (
                <span className="plan-tools">
                  <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('plan.moveUp')}>↑</button>
                  <button type="button" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={t('plan.moveDown')}>↓</button>
                  <button type="button" className="danger" onClick={() => onRemove(r.exId)} aria-label={t('plan.remove')}>×</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
