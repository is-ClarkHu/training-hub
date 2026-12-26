// "Training analysis": four charts, each with one unit on one axis.
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bar, Line } from 'react-chartjs-2'
import { useLanguage } from '../../i18n'
import { useChartTheme } from '../../charts'
import { categoryLabel, getCategories } from '../../categories'
import type { Exercise, ExerciseSet, MeasureType, SportSession, WorkoutEntry } from '../../supabase/types'
import { ACTIVITY_LABEL, exerciseName } from '../log/util'
import { activityByMonth, partBalance, progressionSeries, weeklySets, type ActivityKey } from './stats'

const ACTIVITIES: ActivityKey[] = ['gym', 'bodyweight', 'sport']
const MEASURES: MeasureType[] = ['weight_reps', 'reps_only', 'duration']
const UNIT: Record<MeasureType, string> = { weight_reps: ' lb', reps_only: '', duration: ' min' }
const BAR = { maxBarThickness: 24, borderRadius: { topLeft: 4, topRight: 4 } }

export function TrainingAnalysis({ entries, setMap, exById, sessions, setCount }: {
  entries: WorkoutEntry[]
  setMap: Record<string, ExerciseSet[]>
  exById: Record<string, Exercise>
  sessions: SportSession[]
  setCount: (entryId: string) => number
}) {
  const { t } = useTranslation()
  const { lang } = useLanguage()
  const theme = useChartTheme()
  const [category, setCategory] = useState('')
  const [measure, setMeasure] = useState<MeasureType>('weight_reps')

  const weekly = useMemo(() => weeklySets(entries, setCount), [entries, setCount])
  const parts = useMemo(() => partBalance(entries, exById, setCount), [entries, exById, setCount])
  const activity = useMemo(() => activityByMonth(entries, sessions, exById, setCount), [entries, sessions, exById, setCount])

  const weeklyAvg = Math.round(weekly.data.reduce((a, b) => a + b, 0) / weekly.data.length)
  const partMax = Math.max(1, ...parts.flatMap((p) => [p.sets, p.prev]))
  const monthLabels = activity.months.map((m) => (lang === 'zh' ? `${Number(m.slice(5))}月` : new Date(`${m}-02`).toLocaleString('en', { month: 'short' })))

  const categories = useMemo(() => {
    const used = new Set(entries.flatMap((e) => { const ex = exById[e.exercise_id]; return ex && !ex.is_rehab ? ex.body_parts : [] }))
    return getCategories().filter((c) => used.has(c.key))
  }, [entries, exById])
  const cat = category || categories[0]?.key || ''
  const byMeasure = useMemo(
    () => MEASURES.map((m) => ({ measure: m, ...progressionSeries(entries, setMap, exById, cat, m) })).filter((p) => p.series.length > 0),
    [entries, setMap, exById, cat],
  )
  // A category without the chosen unit falls back to one it has.
  const prog = byMeasure.find((p) => p.measure === measure) ?? byMeasure[0]
  const nameOf = (id: string): string => {
    const ex = exById[id]
    return exerciseName(ex, lang) + (ex.assisted && ex.measure_type === 'weight_reps' ? ` (${t('dash.assisted')})` : '')
  }

  const grid = { x: { grid: { display: false }, border: { color: theme.grid }, ticks: { maxRotation: 0 } }, y: { grid: { color: theme.grid }, border: { display: false }, beginAtZero: true, ticks: { precision: 0, maxTicksLimit: 6 } } }

  return (
    <section className="dash-analysis">
      <div className="th-sectitle">{lang === 'zh' ? '训练分析' : 'Training analysis'}</div>
      <div className="dash-charts">
        <div className="dash-chart">
          <div className="dash-chart-head">
            <span className="th-label">{t('dash.weekly')}</span>
            <small>{t('dash.weeklyAvg', { n: weeklyAvg })}</small>
          </div>
          <div className="dash-cbox">
            <Bar
              data={{
                labels: weekly.labels,
                // The last bar is a week still in progress, so it's drawn lighter.
                datasets: [{ data: weekly.data, backgroundColor: weekly.data.map((_, i) => theme.series[0] + (i === weekly.data.length - 1 ? '80' : '')), ...BAR }],
              }}
              options={{ plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (c) => t('dash.setCount', { n: c.parsed.y }) } } }, scales: grid }}
            />
          </div>
        </div>

        <div className="dash-chart">
          <div className="dash-chart-head">
            <span className="th-label">{t('dash.parts')}</span>
            <small>{t('dash.partsSub')} · <i className="dash-part-key" /> {t('dash.partsPrev')}</small>
          </div>
          <div className="dash-parts">
            {parts.map((p) => (
              <div key={p.part} className="dash-part" title={`${t('dash.partsSub')} ${p.sets} · ${t('dash.partsPrev')} ${p.prev}`}>
                <span>{categoryLabel(p.part, lang)}</span>
                <div className="dash-part-track">
                  <i style={{ width: `${(p.sets / partMax) * 100}%`, background: theme.series[0] }} />
                  {p.prev > 0 && <em style={{ left: `${(p.prev / partMax) * 100}%` }} />}
                </div>
                <b>{p.sets}</b>
              </div>
            ))}
          </div>
        </div>

        <div className="dash-chart dash-chart-wide">
          <span className="th-label">{t('dash.activity')}</span>
          <div className="dash-cbox dash-cbox-short">
            <Bar
              data={{
                labels: monthLabels,
                datasets: ACTIVITIES.map((k, i) => ({ label: ACTIVITY_LABEL[k][lang], data: activity.days[k], backgroundColor: theme.series[i], ...BAR, maxBarThickness: 18 })),
              }}
              options={{
                interaction: { mode: 'index', intersect: false },
                plugins: {
                  legend: { position: 'bottom', labels: { boxWidth: 10, boxHeight: 10, padding: 12 } },
                  tooltip: {
                    callbacks: {
                      label: (c) => {
                        const k = ACTIVITIES[c.datasetIndex]
                        const v = Math.round(activity.volume[k][c.dataIndex] * 10) / 10
                        return t('dash.dayCount', { label: c.dataset.label, n: c.parsed.y, volume: k === 'sport' ? `${v} h` : t('dash.setCount', { n: v }) })
                      },
                    },
                  },
                },
                scales: grid,
              }}
            />
          </div>
        </div>

        <div className="dash-chart dash-chart-wide">
          <span className="th-label">{t('dash.progress')}</span>
          <div className="dash-prog-controls">
            <select className="th-input dash-prog-pick" aria-label={t('dash.progress')} value={cat} onChange={(e) => setCategory(e.target.value)}>
              {categories.map((c) => (<option key={c.key} value={c.key}>{categoryLabel(c.key, lang)}</option>))}
            </select>
            {byMeasure.map((p) => (
              <button key={p.measure} type="button" className={`th-pill ${p === prog ? 'on' : ''}`} aria-pressed={p === prog} onClick={() => setMeasure(p.measure)}>
                {t(`dash.${p.measure}`)}
              </button>
            ))}
          </div>
          {prog ? (
            <>
              <div className="dash-cbox">
                <Line
                  data={{
                    labels: prog.dates.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`),
                    datasets: prog.series.map((s, i) => ({
                      label: nameOf(s.exId), data: s.points.map((p) => p?.value ?? null),
                      borderColor: theme.series[i], backgroundColor: theme.series[i], pointBorderColor: theme.surface,
                      borderWidth: 2, pointBorderWidth: 2, pointRadius: 5, pointHoverRadius: 6, spanGaps: true,
                    })),
                  }}
                  options={{
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                      legend: { display: false },
                      tooltip: {
                        callbacks: {
                          title: (items) => prog.dates[items[0]?.dataIndex] ?? '',
                          label: (c) => {
                            const p = prog.series[c.datasetIndex].points[c.dataIndex]
                            const detail = prog.measure === 'weight_reps' && p && p.label !== `${p.value}` ? ` (${p.label})` : ''
                            return `${c.dataset.label}: ${c.parsed.y}${UNIT[prog.measure]}${detail}`
                          },
                        },
                      },
                    },
                    scales: { x: { ...grid.x, ticks: { maxRotation: 0, autoSkipPadding: 14 } }, y: { ...grid.y, beginAtZero: false } },
                  }}
                />
              </div>
              {/* The legend carries first → latest, so the trend reads without a hover. */}
              <ul className="dash-prog-legend">
                {prog.series.map((s, i) => {
                  const pts = s.points.filter((p) => p != null)
                  return (
                    <li key={s.exId}>
                      <i style={{ background: theme.series[i] }} />
                      <span>{nameOf(s.exId)}</span>
                      <b>{pts.length > 1 && `${pts[0].value} → `}{pts[pts.length - 1].value}{UNIT[prog.measure]}</b>
                    </li>
                  )
                })}
              </ul>
            </>
          ) : <p className="dash-empty">{t('dash.noData')}</p>}
        </div>
      </div>
    </section>
  )
}
