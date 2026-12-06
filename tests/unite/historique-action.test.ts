// Action historique() : passe par le chemin commun des fonctions SQL, et une réponse mal formée devient un échec.
// Le client Supabase est simulé : aucun appel réseau.
import { beforeEach, expect, test, vi } from 'vitest'

const simule = vi.hoisted(() => ({ rpc: vi.fn() }))
// supabase.rpc(...) rend une requête bornée dans le temps par .abortSignal(...) (voir actions.ts).
vi.mock('@/lib/supabase', () => ({
  supabase: { rpc: (...a: unknown[]) => ({ abortSignal: () => simule.rpc(...a) }) },
  configurationPresente: true,
}))

import { historique } from '@/lib/actions'

beforeEach(() => {
  simule.rpc.mockReset()
})

test('appelle historique avec le nombre de jours (30 par défaut) et renvoie la liste', async () => {
  simule.rpc.mockResolvedValue({ data: [], error: null, status: 200 })
  expect(await historique()).toEqual({ ok: true, donnees: [] })
  expect(simule.rpc).toHaveBeenLastCalledWith('historique', { p_jours: 30 })
  await historique(90)
  expect(simule.rpc).toHaveBeenLastCalledWith('historique', { p_jours: 90 })
})

test('réponse mal formée : échec « refuse », jamais une liste', async () => {
  simule.rpc.mockResolvedValue({ data: [{ jour: '2026-12-01' }], error: null, status: 200 })
  const r = await historique()
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.raison).toBe('refuse')
})

test('pas de réseau : raison « reseau »', async () => {
  simule.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
  const r = await historique()
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.raison).toBe('reseau')
})
