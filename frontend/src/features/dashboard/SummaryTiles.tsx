// The four numbers at the top of the Dashboard: this week against the recent average,
// and what got better lately.
import { useTranslation } from 'react-i18next'
import type { WeekTotals } from './stats'

const n1 = (n: number): number => Math.round(n * 10) / 10

export function SummaryTiles({ week, records }: { week: WeekTotals & { avg: WeekTotals | null }; records: string[] }) {
  const { t } = useTranslation()
  const avg = (n: number | undefined) => (n == null ? '' : t('dash.avg', { n }))
  const tiles = [
    { key: 'days', value: week.days, unit: t('dash.dayUnit'), sub: avg(week.avg ? n1(week.avg.days) : undefined) },
    { key: 'sets', value: week.sets, unit: '', sub: avg(week.avg ? Math.round(week.avg.sets) : undefined) },
    { key: 'hours', value: n1(week.hours), unit: t('dash.hourUnit'), sub: avg(week.avg ? n1(week.avg.hours) : undefined) },
    { key: 'records', value: records.length, unit: '', sub: [t('dash.last30'), ...records].join(' · ') },
  ]
  return (
    <div className="dash-kpis">
      {tiles.map((k) => (
        <div key={k.key} className="dash-kpi">
          <span className="dash-kpi-l">{t(`dash.${k.key}`)}</span>
          <span className="dash-kpi-v">{k.value}{k.unit && <small>{k.unit}</small>}</span>
          <span className="dash-kpi-s" title={k.sub}>{k.sub}</span>
        </div>
      ))}
    </div>
  )
}
