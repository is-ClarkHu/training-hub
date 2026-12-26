// @vitest-environment jsdom
// The daily plan through the real Log screen: these cover what only goes wrong between
// the rows, the modal and the store (stale rows, lost drafts, the wrong day).
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const H = vi.hoisted(() => ({ server: {} as Record<string, unknown[]> }))
vi.mock('../../supabase/client', () => {
  const query = (table: string) => {
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: H.server[table] ?? [], error: null }) }
    for (const k of ['order', 'limit', 'gte', 'or']) q[k] = () => q
    return q
  }
  return { currentUserId: () => 'u1', supabase: { from: (t: string) => ({ select: () => query(t), upsert: async () => ({ error: null }) }) } }
})

const d = await import('../../db')
const { clearSyncState, syncNow } = await import('../../sync')
const { LanguageProvider } = await import('../../i18n')
const { UndoProvider } = await import('../../undo')
const { LogScreen } = await import('./LogScreen')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let ids: Record<string, string>
const D = d.today()
const past = d.today(new Date(Date.now() - 3 * 864e5))

const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 60)) })
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const byText = (sel: string, text: string) => {
  const el = all(sel).find((e) => e.textContent?.includes(text))
  if (!el) throw new Error(`no ${sel} with "${text}"`)
  return el
}
const tap = async (el: HTMLElement) => { act(() => el.click()); await settle() }
const type = (el: HTMLElement, value: string) => act(() => {
  el.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})
const reps = () => all('.plan-row [aria-label=reps]').map((e) => (e as HTMLInputElement).value)
const names = async () => (await d.getPlan(D)).map((p) => Object.keys(ids).find((k) => ids[k] === p.item.exercise_id))
const plannedReps = async () => (await d.getPlan(D))[0].sets.map((s) => s.reps)
const loggedSets = async () => {
  const es = (await d.getEntries()).filter((e) => e.date === D)
  return Object.values(await d.getSetsByEntryIds(es.map((e) => e.id))).flat()
}
const open = (name: string) => tap(byText('.plan-open', name))
const done = () => tap(byText('.log-entry-modal > .th-btn', 'Done'))
const add = async (name: string) => { await tap(byText('.plan-actions button', '+ Add exercise')); await tap(byText('.log-entry-modal .log-chip', name)) }

async function mount() {
  document.body.innerHTML = '<div id="r"></div>'
  root = createRoot(document.getElementById('r')!)
  act(() => root.render(<LanguageProvider><UndoProvider><LogScreen /></UndoProvider></LanguageProvider>))
  for (let i = 0; i < 40 && all('.plan-item').length === 0; i++) await settle()
}

beforeEach(async () => {
  H.server = {}
  await d.clearLocalDb()
  clearSyncState()
  vi.stubGlobal('confirm', () => true)
  vi.stubGlobal('alert', vi.fn())
  ids = {}
  for (const [k, part, extra] of [['Bench', 'chest'], ['Fly', 'chest'], ['Curl', 'biceps'], ['Row', 'back'], ['Plank', 'core'], ['Lunge', 'chest', { default_per_side: true }]] as const) {
    ids[k] = (await d.createExercise({ name_zh: k, name_en: k, body_parts: [part], measure_type: 'weight_reps', ...extra })).id
  }
  const day = (label: string, parts: string[], ...ex: string[]) => ({ label, title: label, title_zh: label, title_en: label, body_parts: parts, regions: [], exercise_ids: ex.map((e) => ids[e]) })
  await d.createCycle({ name: 'S', active: true, days: [day('Push', ['chest'], 'Bench', 'Fly', 'Lunge'), day('Pull', ['back', 'biceps'], 'Row')] } as never)
  await d.createEntryWithSets({ date: past, exercise_id: ids.Bench }, [1, 2, 3, 4].map(() => ({ weight: 80, reps: 8 })))
  await mount()
})
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals() })

it('adding an exercise from another day does not pull that day in', async () => {
  await add('Curl'); await done()
  await add('Plank'); await done()
  expect(await names()).toEqual(['Bench', 'Fly', 'Lunge', 'Curl', 'Plank'])
})

it('saving an unplanned exercise does not switch the plan to its day', async () => {
  await tap(byText('.log-picker .th-pill', 'Back'))
  await tap(byText('.log-picker .log-chip', 'Row'))
  type(document.querySelector<HTMLElement>('.log-entry-modal [aria-label=reps]')!, '5')
  await tap(byText('.log-entry-modal > .th-btn', 'Save'))
  expect(all('.plan-name').map((e) => e.textContent)).toEqual(['Bench', 'Fly', 'Lunge'])
})

const elsewhere = () => d.addPlanItems(D, [{ exercise_id: ids.Bench, cycle_id: null, cycle_day_label: null, targets: [100, 100].map((weight) => ({ set_type: 'normal' as const, weight, reps: 5, duration_sec: null, per_side: false, sub_sets: [] })) }])

it('never logs numbers other than the ones on screen', async () => {
  await open('Bench')
  await elsewhere() // another device's plan lands behind the open modal
  await tap(all('.plan-check')[0])
  expect(await loggedSets()).toEqual([])
  expect(reps()).toEqual(['5', '5']) // refreshed to the real plan instead
  await tap(all('.plan-check')[0])
  expect((await loggedSets()).map((s) => [s.weight, s.reps])).toEqual([[100, 5]])
})

it('shows a plan that arrives by sync while the screen is open', async () => {
  const at = '2099-01-01T00:00:00.000Z'
  const base = { user_id: 'u1', updated_at: at, deleted: false }
  H.server.plan_items = [{ ...base, id: 'i', date: D, exercise_id: ids.Curl, sort_order: 1, cycle_id: null, cycle_day_label: null, source: 'manual', ai_proposal_id: null }]
  H.server.planned_sets = [{ ...base, id: 's', plan_item_id: 'i', set_index: 1, set_type: 'normal', weight: 20, reps: 12, duration_sec: null, per_side: false, sub_sets: [] }]
  await act(async () => { await syncNow() })
  await settle()
  expect(all('.plan-name').map((e) => e.textContent)).toContain('Curl')
})

it.each([['a suggestion', false], ['a stored plan', true]])('double-tapping × on %s removes one set', async (_n, stored) => {
  if (stored) { await tap(byText('.plan-actions button', 'Edit')); await tap(all('[aria-label="move down"]')[0]); await tap(byText('.plan-actions button', 'Done')) }
  await open('Bench')
  act(() => { const x = all('.plan-row-del')[1]; x.click(); x.click() })
  await settle()
  expect(reps()).toHaveLength(3)
})

it('keeps an edit when the modal closes without a blur', async () => {
  await open('Bench')
  type(all('.plan-row [aria-label=reps]')[0], '5')
  await done()
  expect(await plannedReps()).toEqual([5, 8, 8, 8])
})

it('keeps a correction to a ticked set when the modal closes without a blur', async () => {
  await open('Bench'); await tap(all('.plan-check')[0])
  type(all('.plan-row [aria-label=reps]')[0], '6')
  await done()
  expect((await loggedSets()).map((s) => s.reps)).toEqual([6])
})

it('does not hand a removed row’s unsaved text to the next row', async () => {
  await open('Bench')
  type(all('.plan-row [aria-label=reps]')[0], '5')
  await tap(all('.plan-row-del')[0])
  expect(reps()).toEqual(['8', '8', '8'])
})

it('still has its rows after undoing the change that stored the plan', async () => {
  await open('Bench')
  type(all('.plan-row [aria-label=reps]')[0], '5'); await done()
  await open('Bench')
  await tap(document.querySelector<HTMLElement>('.undo-btn')!)
  expect(reps()).toHaveLength(4)
  await tap(byText('.log-addset', '+ Add set'))
  expect(reps()).toHaveLength(5)
  expect(await names()).toEqual(['Bench', 'Fly', 'Lunge'])
})

it('+ Add set copies the numbers as corrected after ticking', async () => {
  await open('Bench')
  await tap(all('.plan-check')[3])
  type(all('.plan-row [aria-label=reps]')[3], '6')
  await tap(byText('.log-addset', '+ Add set'))
  expect(reps()).toEqual(['8', '8', '8', '6', '6'])
})

it('starts a per-side exercise without history as per side', async () => {
  await open('Lunge')
  expect(document.querySelector<HTMLInputElement>('.plan-row .log-perside input')!.checked).toBe(true)
})

it("shows what was logged today above the exercise library, not after it", async () => {
  await tap(byText('.log-picker .th-pill', 'Back'))
  await tap(byText('.log-picker .log-chip', 'Row'))
  type(document.querySelector<HTMLElement>('.log-entry-modal [aria-label=reps]')!, '5')
  await tap(byText('.log-entry-modal > .th-btn', 'Save'))
  const order = document.querySelector('.log-session')!.compareDocumentPosition(document.querySelector('.log-picker')!)
  expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

it('the library shows one body part at a time, starting from the cycle day; search covers all', async () => {
  const chips = () => all('.log-picker .log-chip').map((e) => e.textContent)
  expect(chips()).toEqual(['Bench', 'Fly', 'Lunge'])
  await tap(byText('.log-picker .th-pill', 'Back'))
  expect(chips()).toEqual(['Row'])
  type(document.querySelector<HTMLElement>('.log-picker .th-input')!, 'cur')
  await settle()
  expect(chips()).toEqual(['Curl'])
})
