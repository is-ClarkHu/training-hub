// Daily plan storage: the sets you intend to do on a date, entered ahead of time.
// Ticking one logs it (features/plan/tick.ts); nothing here writes the workout log.
import type { PlanItem, PlannedSet } from '../supabase/types'
import { visibleItems, type PlanTarget, type PlanView } from '../features/plan/plan'
import { db } from './db'
import { nowIso } from './helpers'
import { syncFields } from './records'

export interface PlanSeed {
  exercise_id: string
  cycle_id: string | null
  cycle_day_label: string | null
  targets: PlanTarget[]
}

/** Which of these items have ticked sets. Only asked when an exercise has two copies. */
async function tickedItems(items: PlanItem[]): Promise<Set<string>> {
  const live = items.filter((i) => !i.deleted)
  if (new Set(live.map((i) => i.exercise_id)).size === live.length) return new Set()
  const planned = await db.planned_sets.where('plan_item_id').anyOf(live.map((i) => i.id)).toArray()
  const itemOf = new Map(planned.map((p) => [p.id, p.plan_item_id]))
  const linked = await db.sets.filter((s) => !s.deleted && !!s.planned_set_id && itemOf.has(s.planned_set_id)).toArray()
  return new Set(linked.map((s) => itemOf.get(s.planned_set_id!)!))
}

async function withSets(items: PlanItem[]): Promise<PlanView[]> {
  const shown = visibleItems(items, await tickedItems(items))
  const rows = await db.planned_sets.where('plan_item_id').anyOf(shown.map((i) => i.id)).toArray()
  return shown.map((item) => ({
    item,
    sets: rows.filter((s) => !s.deleted && s.plan_item_id === item.id).sort((a, b) => a.set_index - b.set_index),
  }))
}

export async function getPlan(date: string): Promise<PlanView[]> {
  return withSets(await db.plan_items.where('date').equals(date).toArray())
}

/** Every stored plan, keyed by date. */
export async function getAllPlans(): Promise<Record<string, PlanView[]>> {
  const byDate: Record<string, PlanItem[]> = {}
  for (const i of await db.plan_items.toArray()) if (!i.deleted) (byDate[i.date] ??= []).push(i)
  const out: Record<string, PlanView[]> = {}
  for (const [date, items] of Object.entries(byDate)) out[date] = await withSets(items)
  return out
}

/** Append exercises to a date's plan, skipping ones already on it. Returns the new items. */
export async function addPlanItems(date: string, seeds: PlanSeed[]): Promise<PlanView[]> {
  return db.transaction('rw', db.plan_items, db.planned_sets, async () => {
    const live = (await db.plan_items.where('date').equals(date).toArray()).filter((i) => !i.deleted)
    const taken = new Set(live.map((i) => i.exercise_id))
    let order = live.reduce((m, i) => Math.max(m, i.sort_order), 0)
    const added: PlanView[] = []
    for (const seed of seeds) {
      if (taken.has(seed.exercise_id)) continue
      taken.add(seed.exercise_id)
      const item: PlanItem = {
        ...syncFields(), date, exercise_id: seed.exercise_id, sort_order: ++order,
        cycle_id: seed.cycle_id, cycle_day_label: seed.cycle_day_label, source: 'manual', ai_proposal_id: null,
      }
      const sets: PlannedSet[] = seed.targets.map((t, i) => ({ ...syncFields(), ...t, plan_item_id: item.id, set_index: i + 1 }))
      await db.plan_items.add(item)
      await db.planned_sets.bulkAdd(sets)
      added.push({ item, sets })
    }
    return added
  })
}

async function deleteItems(items: PlanItem[]): Promise<void> {
  const ts = nowIso()
  const live = items.filter((i) => !i.deleted)
  await db.plan_items.bulkPut(live.map((i) => ({ ...i, deleted: true, updated_at: ts })))
  const sets = (await db.planned_sets.where('plan_item_id').anyOf(live.map((i) => i.id)).toArray()).filter((s) => !s.deleted)
  await db.planned_sets.bulkPut(sets.map((s) => ({ ...s, deleted: true, updated_at: ts })))
}

/** Take an exercise off its date's plan — including a duplicate row another device made,
 *  which would otherwise surface in its place. Logged sets stay. */
export async function removePlanItem(id: string): Promise<void> {
  await db.transaction('rw', db.plan_items, db.planned_sets, async () => {
    const item = await db.plan_items.get(id)
    if (!item) return
    const sameDay = await db.plan_items.where('date').equals(item.date).toArray()
    await deleteItems(sameDay.filter((i) => i.exercise_id === item.exercise_id))
  })
}

export async function clearPlan(date: string): Promise<void> {
  await db.transaction('rw', db.plan_items, db.planned_sets, async () => {
    await deleteItems(await db.plan_items.where('date').equals(date).toArray())
  })
}

export async function reorderPlan(orderedIds: string[]): Promise<void> {
  const ts = nowIso()
  await db.transaction('rw', db.plan_items, async () => {
    for (const [i, id] of orderedIds.entries()) {
      const item = await db.plan_items.get(id)
      if (item) await db.plan_items.put({ ...item, sort_order: i + 1, updated_at: ts })
    }
  })
}

export async function addPlannedSet(itemId: string, t: PlanTarget): Promise<PlannedSet> {
  return db.transaction('rw', db.planned_sets, async () => {
    const live = (await db.planned_sets.where('plan_item_id').equals(itemId).toArray()).filter((s) => !s.deleted)
    const row: PlannedSet = { ...syncFields(), ...t, plan_item_id: itemId, set_index: live.reduce((m, s) => Math.max(m, s.set_index), 0) + 1 }
    await db.planned_sets.add(row)
    return row
  })
}

export async function patchPlannedSet(id: string, t: Partial<PlanTarget>): Promise<void> {
  const s = await db.planned_sets.get(id)
  if (s && !s.deleted) await db.planned_sets.put({ ...s, ...t, updated_at: nowIso() })
}

export async function removePlannedSet(id: string): Promise<void> {
  const s = await db.planned_sets.get(id)
  if (s) await db.planned_sets.put({ ...s, deleted: true, updated_at: nowIso() })
}
