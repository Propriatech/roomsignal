// Traduction des erreurs Supabase en trois raisons simples : 'refuse', 'reseau', 'session'.
// Le client Supabase est simulé : aucun appel réseau.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { AuthApiError, AuthRetryableFetchError, FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'

// Client simulé : chaque essai règle ce que renvoient rpc, la lecture de `personnes`, la session et les fonctions.
const simule = vi.hoisted(() => {
  const etat = {
    rpc: vi.fn(),
    invoke: vi.fn(),
    // Ligne lue dans `personnes` par personneCourante() (null = la session ne correspond plus à personne).
    ligne: { id: 'p-ana', prenom: 'Ana', role: 'employe', active: true } as Record<string, unknown> | null,
    lectureEnPanne: false,
    // Réponse d'erreur imposée à la lecture de `personnes` (panne du serveur, par exemple), ou null.
    erreurLecture: null as { error: Record<string, unknown>; status: number } | null,
    email: 'p-ana@roomsignal.invalid' as string | null,
    select: vi.fn(),
    eq: vi.fn(),
    // Renouvellement du jeton (auth.refreshSession) : réponse imposée par l'essai.
    rafraichir: vi.fn(),
    // Dernier délai passé à .abortSignal() (rpc) et option signal de functions.invoke.
    signaux: [] as AbortSignal[],
  }
  const lecture = {
    select: (...a: unknown[]) => (etat.select(...a), lecture),
    eq: (...a: unknown[]) => (etat.eq(...a), lecture),
    abortSignal: (signal: AbortSignal) => (etat.signaux.push(signal), lecture),
    maybeSingle: async () =>
      etat.lectureEnPanne
        ? { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }
        : etat.erreurLecture
          ? { data: null, ...etat.erreurLecture }
          : { data: etat.ligne, error: null, status: 200 },
  }
  const supabase = {
    // supabase.rpc(...) rend une requête ; .abortSignal(...) la borne dans le temps puis on l'attend.
    rpc: (...a: unknown[]) => ({
      abortSignal: (signal: AbortSignal) => {
        etat.signaux.push(signal)
        return etat.rpc(...a)
      },
    }),
    from: () => lecture,
    auth: {
      getSession: async () => ({
        data: { session: etat.email ? { user: { id: 'compte-1', email: etat.email } } : null },
        error: null,
      }),
      refreshSession: () => etat.rafraichir(),
    },
    functions: { invoke: (...a: unknown[]) => etat.invoke(...a) },
  }
  return { etat, supabase }
})

vi.mock('@/lib/supabase', () => ({ supabase: simule.supabase, configurationPresente: true }))

import {
  aujourdHui,
  changerCode,
  creerPersonne,
  etatInstallation,
  personneCourante,
  preparationDuJour,
  premierCompte,
  quandSessionPerdue,
  signaler,
  terminer,
} from '@/lib/actions'

const ERREUR_RESEAU = { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }

function reponseHttp(statut: number, corps: unknown) {
  return { data: null, error: new FunctionsHttpError(new Response(JSON.stringify(corps), { status: statut })) }
}

beforeEach(() => {
  simule.etat.rpc.mockReset()
  simule.etat.invoke.mockReset()
  simule.etat.ligne = { id: 'p-ana', prenom: 'Ana', role: 'employe', active: true }
  simule.etat.lectureEnPanne = false
  simule.etat.erreurLecture = null
  simule.etat.select.mockReset()
  simule.etat.eq.mockReset()
  simule.etat.email = 'p-ana@roomsignal.invalid'
  simule.etat.rafraichir.mockReset()
  simule.etat.rafraichir.mockResolvedValue({ data: { session: { access_token: 'neuf' } }, error: null })
  simule.etat.signaux = []
})

const JETON_EXPIRE = { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }

describe('fonctions SQL (RPC)', () => {
  test('succès : ok et données, avec le nom et les arguments de la fonction SQL', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: null, status: 204 })
    expect(await terminer('m-1')).toEqual({ ok: true, donnees: null })
    expect(simule.etat.rpc).toHaveBeenCalledWith('terminer', { p_menage: 'm-1' })
  })

  test('42501 alors que la personne existe encore : refusé, message général en français', async () => {
    simule.etat.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied for function terminer' },
      status: 403,
    })
    const r = await terminer('m-1')
    expect(r).toEqual({ ok: false, raison: 'refuse', message: 'Vous n’avez pas le droit de faire cette action.' })
  })

  test('42501 et la session ne correspond plus à personne : raison session, et l’annonce part', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Session inconnue.' }, status: 403 })
    simule.etat.ligne = null
    const ecoute = vi.fn()
    const arreter = quandSessionPerdue(ecoute)
    const r = await terminer('m-1')
    arreter()
    expect(r).toMatchObject({ ok: false, raison: 'session' })
    expect(ecoute).toHaveBeenCalledTimes(1)
  })

  test('chaque appel est borné dans le temps (15 s) par un signal d’arrêt', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: null, status: 204 })
    await terminer('m-1')
    expect(simule.etat.signaux).toHaveLength(1)
    expect(simule.etat.signaux[0]).toBeInstanceOf(AbortSignal)
  })

  test('appel arrêté au bout du délai (réponse d’erreur TimeoutError, statut 0) : raison réseau, pas d’exception', async () => {
    simule.etat.rpc.mockResolvedValue({
      data: null,
      error: { message: 'TimeoutError: signal timed out', details: '', hint: 'Request was aborted', code: '' },
      status: 0,
    })
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('appel arrêté au bout du délai (AbortError ou TimeoutError levée) : raison réseau, pas d’exception', async () => {
    simule.etat.rpc.mockRejectedValueOnce(new DOMException('signal timed out', 'TimeoutError'))
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
    simule.etat.rpc.mockRejectedValueOnce(new DOMException('aborted', 'AbortError'))
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('jeton expiré (PGRST301) : jeton renouvelé, l’appel est rejoué une fois et réussit, aucune déconnexion', async () => {
    simule.etat.rpc.mockResolvedValueOnce(JETON_EXPIRE).mockResolvedValueOnce({ data: null, error: null, status: 204 })
    const ecoute = vi.fn()
    const arreter = quandSessionPerdue(ecoute)
    const r = await terminer('m-1')
    arreter()
    expect(r).toEqual({ ok: true, donnees: null })
    expect(simule.etat.rafraichir).toHaveBeenCalledTimes(1)
    expect(simule.etat.rpc).toHaveBeenCalledTimes(2)
    expect(ecoute).not.toHaveBeenCalled()
  })

  test('jeton expiré, renouvellement refusé (session invalide) : vérification puis raison session', async () => {
    simule.etat.rpc.mockResolvedValue(JETON_EXPIRE)
    simule.etat.rafraichir.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('Invalid Refresh Token: Refresh Token Not Found', 400, 'refresh_token_not_found'),
    })
    simule.etat.email = null // supabase-js a effacé la session après le refus
    const ecoute = vi.fn()
    const arreter = quandSessionPerdue(ecoute)
    const r = await terminer('m-1')
    arreter()
    expect(r).toMatchObject({ ok: false, raison: 'session' })
    expect(ecoute).toHaveBeenCalledTimes(1)
    expect(simule.etat.rpc).toHaveBeenCalledTimes(1) // rien n'est rejoué
  })

  test('jeton expiré, renouvellement impossible faute de réseau : raison réseau, aucune déconnexion', async () => {
    simule.etat.rpc.mockResolvedValue(JETON_EXPIRE)
    simule.etat.rafraichir.mockResolvedValue({
      data: { session: null },
      error: new AuthRetryableFetchError('Failed to fetch', 0),
    })
    const ecoute = vi.fn()
    const arreter = quandSessionPerdue(ecoute)
    const r = await terminer('m-1')
    arreter()
    expect(r).toMatchObject({ ok: false, raison: 'reseau' })
    expect(ecoute).not.toHaveBeenCalled()
    expect(simule.etat.rpc).toHaveBeenCalledTimes(1)
  })

  test('jeton expiré, renouvellement qui lève une erreur : raison réseau', async () => {
    simule.etat.rpc.mockResolvedValue(JETON_EXPIRE)
    simule.etat.rafraichir.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('jeton encore refusé après renouvellement : pas de seconde reprise, vérification de la session', async () => {
    simule.etat.rpc.mockResolvedValue(JETON_EXPIRE)
    const r = await terminer('m-1')
    expect(simule.etat.rafraichir).toHaveBeenCalledTimes(1)
    expect(simule.etat.rpc).toHaveBeenCalledTimes(2)
    // La personne existe encore (lecture simulée) : refus, pas de déconnexion.
    expect(r).toMatchObject({ ok: false, raison: 'refuse' })
  })

  test('P0001 : refusé avec la phrase du serveur telle quelle', async () => {
    simule.etat.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Trop tard pour annuler.' },
      status: 400,
    })
    expect(await terminer('m-1')).toEqual({ ok: false, raison: 'refuse', message: 'Trop tard pour annuler.' })
  })

  test('erreur fetch renvoyée par supabase-js (statut 0) : raison réseau', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: ERREUR_RESEAU, status: 0 })
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('TypeError levée par fetch : raison réseau', async () => {
    simule.etat.rpc.mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('42501 puis la vérification de la personne échoue faute de réseau : raison réseau, pas session', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'x' }, status: 403 })
    simule.etat.lectureEnPanne = true
    expect(await terminer('m-1')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('42501 puis le serveur répond 503 à la vérification : raison réseau, aucune déconnexion', async () => {
    simule.etat.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'x' }, status: 403 })
    simule.etat.erreurLecture = { error: { code: '', message: 'Service Unavailable' }, status: 503 }
    const ecoute = vi.fn()
    const arreter = quandSessionPerdue(ecoute)
    const r = await terminer('m-1')
    arreter()
    expect(r).toMatchObject({ ok: false, raison: 'reseau' })
    expect(ecoute).not.toHaveBeenCalled()
  })

  test('aujourdHui : la date du jour de l’hôtel, par la fonction SQL aujourd_hui', async () => {
    simule.etat.rpc.mockResolvedValue({ data: '2026-12-02', error: null, status: 200 })
    expect(await aujourdHui()).toEqual({ ok: true, donnees: '2026-12-02' })
    expect(simule.etat.rpc).toHaveBeenCalledWith('aujourd_hui', {})
  })

  test('signaler : textes vides envoyés vides (le serveur les met à null)', async () => {
    simule.etat.rpc.mockResolvedValue({ data: 's-1', error: null, status: 200 })
    expect(await signaler('c-1', ['Ampoule'], null, null)).toEqual({ ok: true, donnees: 's-1' })
    expect(simule.etat.rpc).toHaveBeenCalledWith('signaler', {
      p_chambre: 'c-1',
      p_motifs: ['Ampoule'],
      p_detail: '',
      p_photo: '',
    })
  })

  test('preparationDuJour : une personne absente reste null', async () => {
    const lignes = [{ chambre_id: 'c-1', choix: 'rien', personne_id: null, en_attente: true }]
    simule.etat.rpc.mockResolvedValue({ data: lignes, error: null, status: 200 })
    const r = await preparationDuJour('2026-12-02')
    expect(r).toEqual({ ok: true, donnees: lignes })
  })
})

describe('fonction Edge personnes', () => {
  test('etat : premier_compte_possible devient premierComptePossible', async () => {
    simule.etat.invoke.mockResolvedValue({ data: { premier_compte_possible: true }, error: null })
    expect(await etatInstallation()).toEqual({ ok: true, donnees: { premierComptePossible: true } })
    expect(simule.etat.invoke).toHaveBeenCalledWith('personnes', { body: { action: 'etat' }, signal: expect.any(AbortSignal) })
  })

  test('creer : renvoie id et code', async () => {
    simule.etat.invoke.mockResolvedValue({ data: { id: 'p-2', code: '482913' }, error: null })
    expect(await creerPersonne('Lina', 'employe')).toEqual({ ok: true, donnees: { id: 'p-2', code: '482913' } })
  })

  test('409 code_pris : refusé avec une phrase claire', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(409, { erreur: 'code_pris' }))
    expect(await changerCode('p-2', '482913')).toEqual({
      ok: false,
      raison: 'refuse',
      code: 'code_pris',
      message: 'Ce code est déjà pris : choisissez-en un autre.',
    })
  })

  test('400 code_faible : refusé', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(400, { erreur: 'code_faible' }))
    expect(await premierCompte('Patronne', '123456')).toMatchObject({ ok: false, raison: 'refuse' })
  })

  test('403 et la session ne correspond plus à personne : raison session', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(403, { erreur: 'interdit' }))
    simule.etat.ligne = null
    expect(await creerPersonne('Lina', 'employe')).toMatchObject({ ok: false, raison: 'session' })
  })

  test('403 premier_compte (sans session) : un compte existe déjà, refusé et non session', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(403, { erreur: 'interdit' }))
    simule.etat.email = null
    expect(await premierCompte('Patronne', '924681')).toEqual({
      ok: false,
      raison: 'refuse',
      code: 'compte_existant',
      message: 'Un compte existe déjà : connectez-vous avec votre code.',
    })
  })

  test('chaque appel est borné dans le temps par l’option signal', async () => {
    simule.etat.invoke.mockResolvedValue({ data: { premier_compte_possible: true }, error: null })
    await etatInstallation()
    const options = simule.etat.invoke.mock.calls[0][1] as { signal?: unknown }
    expect(options.signal).toBeInstanceOf(AbortSignal)
  })

  test('401 de la passerelle (jeton expiré) : jeton renouvelé, appel rejoué une fois', async () => {
    simule.etat.invoke
      .mockResolvedValueOnce(reponseHttp(401, { msg: 'Invalid JWT' }))
      .mockResolvedValueOnce({ data: { id: 'p-2', code: '482913' }, error: null })
    expect(await creerPersonne('Lina', 'employe')).toEqual({ ok: true, donnees: { id: 'p-2', code: '482913' } })
    expect(simule.etat.rafraichir).toHaveBeenCalledTimes(1)
    expect(simule.etat.invoke).toHaveBeenCalledTimes(2)
  })

  test('401 de la passerelle, renouvellement refusé et plus de session : raison session', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(401, { msg: 'Invalid JWT' }))
    simule.etat.rafraichir.mockResolvedValue({
      data: { session: null },
      error: new AuthApiError('Invalid Refresh Token', 400, 'refresh_token_not_found'),
    })
    simule.etat.email = null
    expect(await creerPersonne('Lina', 'employe')).toMatchObject({ ok: false, raison: 'session' })
    expect(simule.etat.invoke).toHaveBeenCalledTimes(1)
  })

  test('401 de la passerelle, renouvellement sans réseau : raison réseau', async () => {
    simule.etat.invoke.mockResolvedValue(reponseHttp(401, { msg: 'Invalid JWT' }))
    simule.etat.rafraichir.mockResolvedValue({ data: { session: null }, error: new AuthRetryableFetchError('Failed to fetch', 0) })
    expect(await creerPersonne('Lina', 'employe')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('appel arrêté au bout du délai (FunctionsFetchError d’un TimeoutError) : raison réseau', async () => {
    simule.etat.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsFetchError(new DOMException('signal timed out', 'TimeoutError')),
    })
    expect(await creerPersonne('Lina', 'employe')).toMatchObject({ ok: false, raison: 'reseau' })
  })

  test('échec réseau (FunctionsFetchError) : raison réseau', async () => {
    simule.etat.invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError(new TypeError('Failed to fetch')) })
    expect(await etatInstallation()).toMatchObject({ ok: false, raison: 'reseau' })
  })
})

describe('personneCourante', () => {
  test('lit l’id de la personne dans l’adresse du compte, puis sa ligne (colonnes exactes)', async () => {
    expect(await personneCourante()).toEqual({ id: 'p-ana', prenom: 'Ana', role: 'employe' })
    expect(simule.etat.select).toHaveBeenCalledWith('id, prenom, role, active')
    expect(simule.etat.eq).toHaveBeenCalledWith('id', 'p-ana')
  })

  test('lecture réussie sans ligne : null', async () => {
    simule.etat.ligne = null
    expect(await personneCourante()).toBeNull()
  })

  test('panne du serveur (503) pendant la lecture : erreur levée, jamais null', async () => {
    simule.etat.erreurLecture = { error: { code: '', message: 'Service Unavailable' }, status: 503 }
    await expect(personneCourante()).rejects.toThrow()
  })

  test('jeton refusé à la lecture (PGRST301) : erreur levée, jamais null', async () => {
    simule.etat.erreurLecture = { error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }
    await expect(personneCourante()).rejects.toThrow()
  })

  test('pas de session : null', async () => {
    simule.etat.email = null
    expect(await personneCourante()).toBeNull()
  })

  test('personne désactivée : null', async () => {
    simule.etat.ligne = { id: 'p-ana', prenom: 'Ana', role: 'employe', active: false }
    expect(await personneCourante()).toBeNull()
  })
})
