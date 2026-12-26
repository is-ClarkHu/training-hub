// Per-sport mini-charts (SPEC §8 Sports): hours by tier (doughnut) + weekly hours
// (bar). Uses Chart.js via react-chartjs-2.
import { Doughnut, Bar } from 'react-chartjs-2'
import { useTranslation } from 'react-i18next'
import { useChartTheme } from '../../charts'
import type { Sport, SportSession } from '../../supabase/types'
import type { TranslationTarget } from '../../translation'
import { hoursByField, weeklyHoursCount, attrLabel, fieldLabel, TIER_COLORS } from './util'
import './sports.css'

export function SportCharts({
  sport,
  sessions,
  lang,
}: {
  sport: Sport
  sessions: SportSession[]
  lang: TranslationTarget
}) {
  const { t } = useTranslation()
  const theme = useChartTheme()
  if (sessions.length === 0) {
    return <p className="sport-empty">{t('dash.noSport')}</p>
  }

  const weekly = weeklyHoursCount(sessions)
  // Group hours by the sport's first select field (e.g. frisbee level), if any.
  const selectField = sport.fields?.find((f) => f.type === 'select')
  const byField = selectField ? hoursByField(sessions, selectField) : null

  return (
    <div className="sport-charts">
      {selectField && byField && byField.data.some((n) => n > 0) && (
        <div className="sport-chart">
          <span className="th-label">{lang === 'zh' ? '按' : 'Hours by '}{fieldLabel(selectField, lang)}{lang === 'zh' ? '分组时长' : ''}</span>
          <div className="dash-cbox">
            <Doughnut
              data={{
                labels: byField.labels.map((v) => attrLabel(selectField, v, lang)),
                datasets: [{ data: byField.data, backgroundColor: TIER_COLORS, borderColor: 'transparent', borderWidth: 2 }],
              }}
              options={{ plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } }, tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${Math.round((ctx.parsed as number) * 10) / 10}${lang === 'zh' ? ' 小时' : ' h'}` } } } }}
            />
          </div>
        </div>
      )}

      <div className="sport-chart">
        <span className="th-label">{lang === 'zh' ? '每周时长 / 次数' : 'Weekly hours / count'}</span>
        <div className="dash-cbox">
          <Bar
            data={{
              labels: weekly.labels,
              datasets: [
                { label: lang === 'zh' ? '时长(h)' : 'hours', data: weekly.hours, backgroundColor: theme.series[0], borderRadius: 4, maxBarThickness: 18 },
                { label: lang === 'zh' ? '次数' : 'sessions', data: weekly.count, backgroundColor: theme.series[1], borderRadius: 4, maxBarThickness: 18 },
              ],
            }}
            options={{
              plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 12, padding: 10 } },
                tooltip: {
                  callbacks: {
                    label: (ctx) => {
                      const unit = ctx.datasetIndex === 0 ? (lang === 'zh' ? ' 小时' : ' h') : (lang === 'zh' ? ' 次' : ' sessions')
                      return `${ctx.dataset.label}: ${ctx.parsed.y}${unit}`
                    },
                  },
                },
              },
              scales: {
                x: { grid: { color: theme.grid }, ticks: { maxRotation: 0 } },
                y: { grid: { color: theme.grid }, beginAtZero: true, ticks: { precision: 0 } },
              },
            }}
          />
        </div>
      </div>
    </div>
  )
}
