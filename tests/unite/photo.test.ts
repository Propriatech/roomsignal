// Photos des signalements : les parties sans navigateur (taille cible, nom du fichier, cache des liens signés,
// règle du bouton « Envoyer », traduction des erreurs du stockage, dépôt avec un client simulé).
// reduire() a besoin d'un vrai canvas : il est vérifié au navigateur.
import { beforeEach, describe, expect, test, vi } from 'vitest'

const simule = vi.hoisted(() => {
  const etat = {
    upload: vi.fn(),
    createSignedUrl: vi.fn(),
  }
  const supabase = {
    storage: {
      from: (seau: string) => {
        if (seau !== 'signalements') throw new Error(`seau inattendu ${seau}`)
        return { upload: etat.upload, createSignedUrl: etat.createSignedUrl }
      },
    },
    rpc: vi.fn(),
    from: () => ({
      select: () => ({
        eq: () => ({
          abortSignal: () => ({
            maybeSingle: async () => ({ data: { id: 'p', prenom: 'Ana', role: 'employe', active: true }, error: null }),
          }),
        }),
      }),
    }),
    auth: { getSession: async () => ({ data: { session: { user: { id: 'compte-1', email: 'p@roomsignal.invalid' } } }, error: null }) },
  }
  return { etat, supabase }
})

vi.mock('@/lib/supabase', () => ({ supabase: simule.supabase, configurationPresente: true }))

import { DELAI_APPEL_MS } from '@/lib/actions'
import {
  cheminPhoto,
  cheminValide,
  creerCacheLiens,
  DELAI_PHOTO_MS,
  deposer,
  dimensionsCible,
  lienPhoto,
  peutEnvoyerSignalement,
  traduireErreurStockage,
} from '@/lib/photo'

const CHAMBRE = '8c0a10ce-2d9a-42c5-8e51-f4be9ef2671e'
const UUID = '10f122de-3180-463d-817e-08ca661024f2'

describe('dimensionsCible : grand côté 1600 px au plus, proportions gardées', () => {
  test('paysage', () => expect(dimensionsCible(4000, 3000)).toEqual({ largeur: 1600, hauteur: 1200 }))
  test('portrait', () => expect(dimensionsCible(3024, 4032)).toEqual({ largeur: 1200, hauteur: 1600 }))
  test('déjà petite : inchangée', () => expect(dimensionsCible(800, 600)).toEqual({ largeur: 800, hauteur: 600 }))
  test('exactement 1600 : inchangée', () => expect(dimensionsCible(1600, 900)).toEqual({ largeur: 1600, hauteur: 900 }))
  test('autre maximum (1280)', () => expect(dimensionsCible(4000, 3000, 1280)).toEqual({ largeur: 1280, hauteur: 960 }))
  test('arrondi, jamais 0', () => expect(dimensionsCible(10000, 3)).toEqual({ largeur: 1600, hauteur: 1 }))
})

describe('cheminPhoto / cheminValide : le nom que signaler() accepte', () => {
  test('AAAA-MM-JJ/<chambre>/<uuid>.jpg', () => {
    const c = cheminPhoto('2026-12-02', CHAMBRE, UUID)
    expect(c).toBe(`2026-12-02/${CHAMBRE}/${UUID}.jpg`)
    expect(cheminValide(c, '2026-12-02', CHAMBRE)).toBe(true)
  })
  test('uuid tiré au hasard par défaut', () => {
    const c = cheminPhoto('2026-12-02', CHAMBRE)
    expect(cheminValide(c, '2026-12-02', CHAMBRE)).toBe(true)
    expect(c).not.toBe(cheminPhoto('2026-12-02', CHAMBRE))
  })
  test('autre jour, autre chambre, dossier en trop, autre extension : invalide', () => {
    const autre = '9359e0af-3a36-4c61-a691-cc31339778eb'
    expect(cheminValide(`2026-12-01/${CHAMBRE}/${UUID}.jpg`, '2026-12-02', CHAMBRE)).toBe(false)
    expect(cheminValide(`2026-12-02/${autre}/${UUID}.jpg`, '2026-12-02', CHAMBRE)).toBe(false)
    expect(cheminValide(`2026-12-02/${CHAMBRE}/x/${UUID}.jpg`, '2026-12-02', CHAMBRE)).toBe(false)
    expect(cheminValide(`2026-12-02/${CHAMBRE}/${UUID}.png`, '2026-12-02', CHAMBRE)).toBe(false)
    expect(cheminValide(`2026-12-02/${CHAMBRE}/${UUID}.jpg/`, '2026-12-02', CHAMBRE)).toBe(false)
  })
  test('jour ou chambre mal formés : erreur (jamais un nom que le serveur refusera)', () => {
    expect(() => cheminPhoto('02/12/2026', CHAMBRE, UUID)).toThrow()
    expect(() => cheminPhoto('2026-12-02', 'chambre-101', UUID)).toThrow()
  })
})

describe('peutEnvoyerSignalement : au moins un motif OU une photo', () => {
  test.each([
    [0, false, false],
    [1, false, true],
    [0, true, true],
    [2, true, true],
  ])('%i motif(s), photo %s → %s', (motifs, photo, attendu) => {
    expect(peutEnvoyerSignalement(motifs, photo)).toBe(attendu)
  })
})

describe('creerCacheLiens : un lien signé par photo, gardé jusqu’à peu avant son expiration', () => {
  test('deuxième demande : servie par le cache', async () => {
    const signer = vi.fn(async (c: string) => `https://x/${c}?t=1`)
    let t = 0
    const cache = creerCacheLiens(signer, () => t)
    expect(await cache('a.jpg')).toBe('https://x/a.jpg?t=1')
    t = 30 * 60_000
    expect(await cache('a.jpg')).toBe('https://x/a.jpg?t=1')
    expect(signer).toHaveBeenCalledTimes(1)
  })
  test('demandes simultanées : une seule signature', async () => {
    const signer = vi.fn(async (c: string) => `lien-${c}`)
    const cache = creerCacheLiens(signer, () => 0)
    const [a, b] = await Promise.all([cache('a.jpg'), cache('a.jpg')])
    expect(a).toBe(b)
    expect(signer).toHaveBeenCalledTimes(1)
  })
  test('expiré (ou presque) : signé de nouveau', async () => {
    let n = 0
    const signer = vi.fn(async () => `lien-${++n}`)
    let t = 0
    const cache = creerCacheLiens(signer, () => t)
    expect(await cache('a.jpg')).toBe('lien-1')
    t = 56 * 60_000 // le lien vaut 1 heure ; renouvelé 5 minutes avant
    expect(await cache('a.jpg')).toBe('lien-2')
  })
  test('erreur : pas gardée, la demande suivante réessaie', async () => {
    const signer = vi.fn<(c: string) => Promise<string | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce('lien')
    const cache = creerCacheLiens(signer, () => 0)
    expect(await cache('a.jpg')).toBeNull()
    expect(await cache('a.jpg')).toBe('lien')
    expect(signer).toHaveBeenCalledTimes(2)
  })
  test('rejet du signataire : null, pas gardé', async () => {
    const signer = vi.fn<(c: string) => Promise<string | null>>().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce('lien')
    const cache = creerCacheLiens(signer, () => 0)
    expect(await cache('a.jpg')).toBeNull()
    expect(await cache('a.jpg')).toBe('lien')
  })
  test('photos différentes : clés différentes', async () => {
    const signer = vi.fn(async (c: string) => `lien-${c}`)
    const cache = creerCacheLiens(signer, () => 0)
    expect(await cache('a.jpg')).toBe('lien-a.jpg')
    expect(await cache('b.jpg')).toBe('lien-b.jpg')
  })
})

describe('traduireErreurStockage', () => {
  test('pas de réponse : reseau', () => {
    expect(traduireErreurStockage(new TypeError('Failed to fetch'))).toBe('reseau')
    expect(traduireErreurStockage(new DOMException('Délai dépassé.', 'TimeoutError'))).toBe('reseau')
    expect(traduireErreurStockage({ name: 'StorageUnknownError', message: 'Failed to fetch', originalError: new TypeError('x') })).toBe('reseau')
  })
  test('trop lourde, mauvais format, droit, autre', () => {
    expect(traduireErreurStockage({ message: 'The object exceeded the maximum allowed size', status: 413, statusCode: '413' })).toBe('trop_lourde')
    expect(traduireErreurStockage({ message: 'mime type image/png is not supported', status: 415, statusCode: '415' })).toBe('format')
    expect(traduireErreurStockage({ message: 'new row violates row-level security policy', status: 400, statusCode: '403' })).toBe('droit')
    expect(traduireErreurStockage({ message: 'jwt expired', status: 400, statusCode: '401' })).toBe('droit')
    expect(traduireErreurStockage({ message: 'Internal', status: 500, statusCode: '500' })).toBe('autre')
  })
})

describe('deposer', () => {
  beforeEach(() => {
    simule.etat.upload.mockReset()
  })
  const blob = new Blob(['x'], { type: 'image/jpeg' })

  test('réussi : renvoie le chemin, type image/jpeg, jamais de remplacement', async () => {
    simule.etat.upload.mockResolvedValue({ data: { path: 'p' }, error: null })
    const r = await deposer(blob, CHAMBRE, '2026-12-02')
    expect(r.ok).toBe(true)
    const chemin = r.ok ? r.donnees : ''
    expect(cheminValide(chemin, '2026-12-02', CHAMBRE)).toBe(true)
    expect(simule.etat.upload).toHaveBeenCalledWith(chemin, blob, { contentType: 'image/jpeg', upsert: false })
  })
  test('réseau absent : raison reseau', async () => {
    simule.etat.upload.mockResolvedValue({ data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch' } })
    expect(await deposer(blob, CHAMBRE, '2026-12-02')).toMatchObject({ ok: false, raison: 'reseau' })
    simule.etat.upload.mockRejectedValue(new TypeError('Load failed'))
    expect(await deposer(blob, CHAMBRE, '2026-12-02')).toMatchObject({ ok: false, raison: 'reseau' })
  })
  test('trop lourde : refus avec une phrase française', async () => {
    simule.etat.upload.mockResolvedValue({ data: null, error: { message: 'too large', status: 413, statusCode: '413' } })
    expect(await deposer(blob, CHAMBRE, '2026-12-02')).toEqual({
      ok: false,
      raison: 'refuse',
      message: 'Photo trop lourde (2 Mo au plus).',
    })
  })
  test('dépôt qui ne répond jamais : « Pas de connexion » au bout de DELAI_PHOTO_MS (60 s), pas avant', async () => {
    vi.useFakeTimers()
    try {
      simule.etat.upload.mockReturnValue(new Promise(() => {}))
      let resultat: unknown = null
      void deposer(blob, CHAMBRE, '2026-12-02').then((r) => (resultat = r))
      await vi.advanceTimersByTimeAsync(DELAI_PHOTO_MS - 1)
      expect(resultat).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(resultat).toMatchObject({ ok: false, raison: 'reseau' })
    } finally {
      vi.useRealTimers()
    }
  })
  test('droit refusé, session encore valable : refus « pas le droit »', async () => {
    simule.etat.upload.mockResolvedValue({ data: null, error: { message: 'rls', status: 400, statusCode: '403' } })
    expect(await deposer(blob, CHAMBRE, '2026-12-02')).toMatchObject({ ok: false, raison: 'refuse' })
  })
})

describe('lienPhoto', () => {
  test('signature qui ne répond jamais : null au bout de 15 s (la photo s’affiche « indisponible »)', async () => {
    vi.useFakeTimers()
    try {
      simule.etat.createSignedUrl.mockReturnValue(new Promise(() => {}))
      let lien: string | null | undefined
      void lienPhoto(`2026-12-02/${CHAMBRE}/${CHAMBRE}.jpg`).then((l) => (lien = l))
      await vi.advanceTimersByTimeAsync(DELAI_APPEL_MS)
      expect(lien).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
