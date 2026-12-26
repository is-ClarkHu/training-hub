// Unified activity picker (SPEC §7.1, redesigned): sports + exercises in one
// selector, grouped. Pick a sport → sport-session form; pick an exercise →
// set inputs. Exercises grouped by the 7 body parts; sports in their own group.
import { useMemo, useState } from 'react'
import { type Exercise, type Sport } from '../../supabase/types'
import { useCategories, categoryLabel } from '../../categories'
import type { TranslationTarget } from '../../translation'
import { exerciseName, sortExercises } from './util'

function sportLabel(s: Sport, lang: TranslationTarget): string {
  return (lang === 'zh' ? s.name_zh : s.name_en) || s.name_zh || s.name_en
}

export function ExercisePicker({
  lang,
  exercises,
  sports = [],
  startAt,
  selectedId,
  onSelect,
  onSelectSport,
  onAddNew,
}: {
  lang: TranslationTarget
  exercises: Exercise[]
  sports?: Sport[]
  /** Show one group at a time, opening on this category. Omit to list every group. */
  startAt?: string
  selectedId: string | null
  onSelect: (ex: Exercise) => void
  onSelectSport?: (s: Sport) => void
  onAddNew?: (query: string) => void
}) {
  const [query, setQuery] = useState('')
  // Remembered with the start it was picked under, so a new cycle day moves the picker along.
  const [picked, setPicked] = useState<{ startAt?: string; key: string } | null>(null)
  const cats = useCategories()
  const catOrder = cats.map((c) => c.key)

  const q = query.trim().toLowerCase()
  const exGroups = useMemo(() => {
    const matches = exercises.filter(
      (e) => !q || e.name_zh.toLowerCase().includes(q) || e.name_en.toLowerCase().includes(q),
    )
    // Rehab moves get their own group (below) — keep them out of the body-part groups.
    return cats.map((c) => ({ bp: c.key, items: sortExercises(matches.filter((e) => e.body_parts.includes(c.key) && !e.is_rehab), lang, catOrder) })).filter(
      (g) => g.items.length > 0,
    )
  }, [exercises, q, cats, catOrder, lang])
  const rehabMatches = useMemo(
    () => sortExercises(exercises.filter(
      (e) => e.is_rehab && (!q || e.name_zh.toLowerCase().includes(q) || e.name_en.toLowerCase().includes(q)),
    ), lang, catOrder),
    [exercises, q, lang, catOrder],
  )
  const sportMatches = sports.filter(
    (s) => !q || s.name_zh.toLowerCase().includes(q) || s.name_en.toLowerCase().includes(q),
  )

  const empty = exercises.length === 0 && sports.length === 0
  const groups = [
    ...exGroups.map(({ bp, items }) => ({ key: bp as string, label: categoryLabel(bp, lang), items: items.map((ex) => exChip(ex)) })),
    { key: '_rehab', label: lang === 'zh' ? '康复' : 'Rehab', items: rehabMatches.map((ex) => exChip(ex, 'rehab')) },
    { key: '_sport', label: lang === 'zh' ? '运动' : 'Sports', items: sportMatches.map((s) => chip(s.id, sportLabel(s, lang), 'sport', () => onSelectSport?.(s))) },
  ].filter((g) => g.items.length > 0)
  // A search looks everywhere, so it drops back to the grouped list.
  const single = startAt !== undefined && !q
  const want = picked && picked.startAt === startAt ? picked.key : startAt
  const active = groups.find((g) => g.key === want) ?? groups[0]

  function chip(id: string, label: string, kind: string, onClick: () => void) {
    return (
      <button key={id} type="button" className={`log-chip ${kind} ${selectedId === id ? 'is-selected' : ''}`} onClick={onClick}>
        {label}
      </button>
    )
  }
  function exChip(ex: Exercise, kind = '') {
    return chip(ex.id, exerciseName(ex, lang), kind, () => onSelect(ex))
  }

  return (
    <div className="log-picker">
      <div className="log-row">
        <input
          className="th-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={lang === 'zh' ? '搜索动作 / 运动…' : 'Search activities…'}
        />
        {onAddNew && (
          <button className="th-btn-ghost log-suggest" type="button" onClick={() => onAddNew(query)}>
            {lang === 'zh' ? '+ 新动作' : '+ Exercise'}
          </button>
        )}
      </div>

      {empty ? (
        <p className="log-empty">{lang === 'zh' ? '还没有动作 —— 用「+ 新动作」添加' : 'No activities yet — add one with “+ Exercise”.'}</p>
      ) : (
        <>
          {single && (
            <div className="log-cats" role="group" aria-label={lang === 'zh' ? '分类' : 'Category'}>
              {groups.map((g) => (
                <button key={g.key} type="button" className={`th-pill ${g === active ? 'on' : ''}`} aria-pressed={g === active} onClick={() => setPicked({ startAt, key: g.key })}>
                  {g.label}
                </button>
              ))}
            </div>
          )}
          <div className="log-groups">
            {(single ? groups.filter((g) => g === active) : groups).map((g) => (
              <div key={g.key} className="log-group">
                {!single && <span className="log-group-label">{g.label}</span>}
                <div className="log-chips">{g.items}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
