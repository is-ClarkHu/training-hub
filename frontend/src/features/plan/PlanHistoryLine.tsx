// One dim line on a past day that had a plan: how much of it got done, expandable to
// planned vs actual per exercise.
import { useTranslation } from 'react-i18next'
import type { Exercise, ExerciseSet } from '../../supabase/types'
import type { TranslationTarget } from '../../translation'
import { exerciseName } from '../log/util'
import { formatTarget, planVsActual, targetsFromLast, type PlanView } from './plan'
import './plan.css'

export function PlanHistoryLine({ plan, logged, exById, lang, discreet }: {
  plan: PlanView[]
  logged: ExerciseSet[]
  exById: Record<string, Exercise>
  lang: TranslationTarget
  discreet: boolean
}) {
  const { t } = useTranslation()
  const { planned, done } = planVsActual(plan, logged)
  if (planned === 0) return null
  return (
    <details className="plan-history">
      <summary>{t('plan.history', { planned, done })}</summary>
      <ul>
        {plan.map(({ item, sets }) => {
          const ex = exById[item.exercise_id]
          if (!ex) return null
          const actual = logged.filter((s) => sets.some((p) => p.id === s.planned_set_id))
          const show = (list: Parameters<typeof formatTarget>[0]) => (discreet ? '•••' : formatTarget(list, ex.measure_type, ex.duration_hm) || '—')
          return (
            <li key={item.id}>
              <span className="plan-history-name">{exerciseName(ex, lang)}</span>
              <span>{show(sets)}</span>
              <span aria-hidden="true">→</span>
              <span className={actual.length >= sets.length ? 'is-full' : ''}>{actual.length > 0 ? show(targetsFromLast(actual)) : '—'}</span>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
