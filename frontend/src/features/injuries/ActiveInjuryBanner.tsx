// Active-injury banner (SPEC §6A): any non-recovered injury surfaces here. Used
// on the Injuries tab, and as a single line on the Dashboard (which details injuries
// further down). Renders nothing when clear.
import { useTranslation } from 'react-i18next'
import type { Injury } from '../../supabase/types'
import type { TranslationTarget } from '../../translation'
import { INJURY_STATUS_LABELS, bodyAreaLabel, daysSince } from './util'

export function ActiveInjuryBanner({
  injuries,
  lang,
  compact = false,
}: {
  injuries: Injury[]
  lang: TranslationTarget
  compact?: boolean
}) {
  const { t } = useTranslation()
  const active = injuries.filter((i) => i.status !== 'recovered')

  if (active.length === 0) return null

  if (compact) {
    return (
      <div className="inj-banner compact" role="status">
        <span aria-hidden="true">⚠️</span>
        <span className="inj-banner-line">
          <b>{t('dash.injuries', { count: active.length })}</b> · {active.map((i) => bodyAreaLabel(i, lang)).join(lang === 'zh' ? '、' : ', ')}
        </span>
      </div>
    )
  }

  return (
    <div className="inj-banner" role="status">
      <span className="inj-banner-icon" aria-hidden="true">⚠️</span>
      <div>
        <div className="inj-banner-title">{lang === 'zh' ? `活动伤病 · ${active.length}` : `Active injuries · ${active.length}`}</div>
        <div className="inj-banner-list">
          {active.map((i) => (
            <span key={i.id} className="inj-banner-item">
              <strong>{bodyAreaLabel(i, lang)}</strong> · {INJURY_STATUS_LABELS[i.status][lang]} · {daysSince(i.started_on)}{lang === 'zh' ? '天' : 'd'}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
