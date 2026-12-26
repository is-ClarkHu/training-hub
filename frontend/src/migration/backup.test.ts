import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('../supabase/client', () => ({ supabase: {}, currentUserId: () => 'u1' }))
const { addPlanItems, clearLocalDb, createExercise, getPlan } = await import('../db')
const { importBackup } = await import('./backup')

beforeEach(async () => { await clearLocalDb() })

it('repoints planned exercises that merge into an existing one', async () => {
  const kept = await createExercise({ name_zh: '卧推', name_en: 'Bench', body_parts: ['chest'], measure_type: 'weight_reps' })
  const [p] = await addPlanItems('2026-12-25', [{ exercise_id: 'old', cycle_id: null, cycle_day_label: null, targets: [] }])
  await importBackup(JSON.stringify({ tables: { exercises: [{ ...kept, id: 'old' }], plan_items: [{ ...p.item, exercise_id: 'old' }] } }))
  expect((await getPlan('2026-12-25'))[0].item.exercise_id).toBe(kept.id)
})
