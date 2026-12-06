// Connexion par code et gestion des personnes : les deux fonctions Edge, appelées en HTTPS avec la clé anon.
import { beforeEach, describe, expect, test } from 'vitest'
import { admin, appeler, DOMAINE_COMPTES, en, ouvrirSession, poserCode, preflight, remettreAZero, type Client, type Jeu } from '../outils'

// Codes d'essai connus (aucune suite évidente).
const CODE_ANA = '246810'
const CODE_DIRECTION = '135792'
const MAUVAIS = '864209'

let jeu: Jeu
beforeEach(async () => {
  // Remet aussi à zéro les tentatives : chaque essai part d'un compteur vide pour l'appareil ET pour l'IP.
  jeu = await remettreAZero()
  await Promise.all([poserCode(jeu.personnes.Ana, CODE_ANA), poserCode(jeu.personnes.Direction, CODE_DIRECTION)])
})

const appareil = () => `essai-${crypto.randomUUID()}`
const connexion = (code: unknown, app: string) => appeler('connexion', { code, appareil: app })

/** Se connecte avec ce code et renvoie un client à vraie session. */
async function seConnecter(code: string): Promise<Client> {
  const r = await connexion(code, appareil())
  expect(r, JSON.stringify(r.corps)).toMatchObject({ statut: 200 })
  return ouvrirSession(r.corps.token_hash)
}

/** Ce que la session lit dans `personnes` (un employé ne lit que sa ligne). */
async function personnesLues(c: Client) {
  const r = await c.from('personnes').select('id, prenom, role, active')
  expect(r.error).toBeNull()
  return r.data!
}

async function nombreDeTentatives(): Promise<number> {
  const r = await admin.from('tentatives_connexion').select('id', { count: 'exact', head: true })
  expect(r.error).toBeNull()
  return r.count!
}

test('bon code : token_hash, puis verifyOtp ouvre une session dont moi() est Ana', async () => {
  const r = await connexion(CODE_ANA, appareil())
  expect(r.statut).toBe(200)
  expect(Object.keys(r.corps)).toEqual(['token_hash'])
  expect(typeof r.corps.token_hash).toBe('string')

  const ana = await ouvrirSession(r.corps.token_hash)
  // moi() = Ana : sa session lit sa seule ligne de personnes, et ses 2 ménages du jour.
  expect(await personnesLues(ana)).toEqual([{ id: jeu.personnes.Ana, prenom: 'Ana', role: 'employe', active: true }])
  const menages = await ana.from('menages').select('id')
  expect(menages.data?.map((m) => m.id).sort()).toEqual([jeu.menages['101'], jeu.menages['102']].sort())
  // Un succès ne laisse aucune trace dans le compteur.
  expect(await nombreDeTentatives()).toBe(0)
})

test('mauvais code : 401 et essais_restants = 4', async () => {
  const r = await connexion(MAUVAIS, appareil())
  expect(r).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 } })
})

test('5 mauvais codes du même appareil : 429 au 6e, même avec le bon code', async () => {
  const app = appareil()
  for (let i = 0; i < 5; i++) {
    expect(await connexion(MAUVAIS, app)).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 - i } })
  }
  const avant = Date.now()
  const r = await connexion(CODE_ANA, app)
  expect(r.statut).toBe(429)
  expect(Object.keys(r.corps).sort()).toEqual(['erreur', 'jusqua'])
  expect(r.corps.erreur).toBe('bloque')
  // jusqua : environ 15 minutes après le premier échec, donc entre 14 et 15 minutes d'ici.
  const reste = Date.parse(r.corps.jusqua) - avant
  expect(reste).toBeGreaterThan(14 * 60_000)
  expect(reste).toBeLessThanOrEqual(15 * 60_000)
  // Toujours bloqué ensuite, et un appel bloqué n'allonge pas le blocage.
  const encore = await connexion(CODE_ANA, app)
  expect(encore).toEqual({ statut: 429, corps: { erreur: 'bloque', jusqua: r.corps.jusqua } })
})

test('un autre appareil n’est pas bloqué par le premier', async () => {
  const bloque = appareil()
  for (let i = 0; i < 5; i++) expect((await connexion(MAUVAIS, bloque)).statut).toBe(401)
  expect((await connexion(CODE_ANA, bloque)).statut).toBe(429)

  const autre = appareil()
  expect(await connexion(MAUVAIS, autre)).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 } })
  expect((await connexion(CODE_ANA, autre)).statut).toBe(200)
})

test('30 mauvais codes depuis la même IP avec 30 appareils : 429 au 31e', async () => {
  // Tous les essais partent de cette machine, donc de la même IP. Le compteur a été vidé par remettreAZero().
  for (let i = 0; i < 30; i++) {
    expect(await connexion(MAUVAIS, appareil())).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 } })
  }
  const r = await connexion(CODE_ANA, appareil())
  expect(r.statut).toBe(429)
  expect(r.corps.erreur).toBe('bloque')
}, 120_000)

test('code qui n’est pas 6 chiffres : 401 sans requête en base', async () => {
  const app = appareil()
  // Variantes du bon code d'Ana : aucune n'ouvre de session, chacune compte comme un échec.
  const variantes = [`${CODE_ANA}1`, ` ${CODE_ANA}`, CODE_ANA.slice(0, 5), 246810, "' or 1=1 --"]
  for (const [i, code] of variantes.entries()) {
    const r = await connexion(code, app)
    if (i < 5) expect(r).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 - i } })
  }
  // Le 6e appel de cet appareil est bloqué : les codes mal formés ont bien été comptés.
  expect((await connexion(CODE_ANA, app)).statut).toBe(429)
  // Appareil absent, vide ou trop long : 400, rien d'enregistré.
  const avant = await nombreDeTentatives()
  for (const corps of [{ code: CODE_ANA }, { code: CODE_ANA, appareil: '' }, { code: CODE_ANA, appareil: 'x'.repeat(101) }]) {
    expect(await appeler('connexion', corps)).toEqual({ statut: 400, corps: { erreur: 'requete' } })
  }
  expect(await nombreDeTentatives()).toBe(avant)
})

test('personnes.creer par Direction : renvoie un code à 6 chiffres unique, la personne se connecte avec', async () => {
  const direction = await seConnecter(CODE_DIRECTION)
  const r = await appeler('personnes', { action: 'creer', prenom: '  Lina ', role: 'employe' }, direction)
  expect(r.statut).toBe(200)
  expect(Object.keys(r.corps).sort()).toEqual(['code', 'id'])
  expect(r.corps.code).toMatch(/^[0-9]{6}$/)
  expect([CODE_ANA, CODE_DIRECTION]).not.toContain(r.corps.code)

  const ligne = await admin.from('personnes').select('prenom, role, active, code_empreinte, compte_id').eq('id', r.corps.id).single()
  expect(ligne.data).toMatchObject({ prenom: 'Lina', role: 'employe', active: true })
  expect(ligne.data!.code_empreinte).toMatch(/^[0-9a-f]{64}$/)
  expect(ligne.data!.compte_id).not.toBeNull()

  const lina = await seConnecter(r.corps.code)
  expect(await personnesLues(lina)).toEqual([{ id: r.corps.id, prenom: 'Lina', role: 'employe', active: true }])

  // Deux créations de suite : deux codes différents.
  const r2 = await appeler('personnes', { action: 'creer', prenom: 'Nora', role: 'controleuse' }, direction)
  expect(r2.statut).toBe(200)
  expect(r2.corps.code).not.toBe(r.corps.code)

  // Requêtes mal formées : 400.
  for (const corps of [
    { action: 'creer', prenom: '', role: 'employe' },
    { action: 'creer', prenom: 'Zoé', role: 'patron' },
    { action: 'creer', prenom: 'Zoé', role: 'employe', code: '12345' },
    { action: 'inconnue' },
  ]) {
    expect(await appeler('personnes', corps, direction)).toEqual({ statut: 400, corps: { erreur: 'requete' } })
  }
})

test('personnes.creer par Ana ou sans session : 403', async () => {
  const corps = { action: 'creer', prenom: 'Intrus', role: 'direction' }
  const interdit = { statut: 403, corps: { erreur: 'interdit' } }
  expect(await appeler('personnes', corps, await en('Ana'))).toEqual(interdit)
  expect(await appeler('personnes', corps, await en('Sofia'))).toEqual(interdit)
  expect(await appeler('personnes', corps)).toEqual(interdit)
  // Ni changer un code ni désactiver.
  expect(await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Ana }, await en('Ana'))).toEqual(interdit)
  expect(await appeler('personnes', { action: 'desactiver', id: jeu.personnes.Marta })).toEqual(interdit)
  const intrus = await admin.from('personnes').select('id').eq('prenom', 'Intrus')
  expect(intrus.data).toEqual([])
})

test('changer_code : l’ancienne session d’Ana est refusée à la lecture suivante, le nouveau code marche', async () => {
  const ana = await seConnecter(CODE_ANA)
  expect(await personnesLues(ana)).toHaveLength(1)

  const direction = await seConnecter(CODE_DIRECTION)
  const r = await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Ana }, direction)
  expect(r.statut).toBe(200)
  expect(Object.keys(r.corps)).toEqual(['code'])
  expect(r.corps.code).toMatch(/^[0-9]{6}$/)
  expect(r.corps.code).not.toBe(CODE_ANA)

  // L'ancienne session ne lit plus rien.
  expect(await personnesLues(ana)).toEqual([])
  expect((await ana.from('menages').select('id')).data).toEqual([])
  // L'ancien code est refusé, le nouveau ouvre une session d'Ana.
  expect((await connexion(CODE_ANA, appareil())).statut).toBe(401)
  const nouvelle = await seConnecter(r.corps.code)
  expect((await personnesLues(nouvelle)).map((p) => p.id)).toEqual([jeu.personnes.Ana])

  // Code choisi par la direction.
  const choisi = await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Ana, code: '975318' }, direction)
  expect(choisi).toEqual({ statut: 200, corps: { code: '975318' } })
  expect((await personnesLues(await seConnecter('975318'))).map((p) => p.id)).toEqual([jeu.personnes.Ana])
  // Personne inconnue : 404.
  expect(
    await appeler('personnes', { action: 'changer_code', id: crypto.randomUUID() }, direction),
  ).toEqual({ statut: 404, corps: { erreur: 'introuvable' } })
})

test('desactiver : session refusée, code refusé, la personne reste dans la table avec active = false', async () => {
  const ana = await seConnecter(CODE_ANA)
  const direction = await seConnecter(CODE_DIRECTION)
  const avant = await admin.from('personnes').select('compte_id').eq('id', jeu.personnes.Ana).single()

  expect(await appeler('personnes', { action: 'desactiver', id: jeu.personnes.Ana }, direction)).toEqual({ statut: 200, corps: {} })

  expect(await personnesLues(ana)).toEqual([])
  expect(await connexion(CODE_ANA, appareil())).toEqual({ statut: 401, corps: { erreur: 'code', essais_restants: 4 } })

  const ligne = await admin.from('personnes').select('prenom, active, compte_id, code_empreinte').eq('id', jeu.personnes.Ana).single()
  expect(ligne.data).toMatchObject({ prenom: 'Ana', active: false, compte_id: null })
  expect(ligne.data!.code_empreinte).not.toMatch(/^[0-9a-f]{64}$/)
  // Le compte Auth a disparu.
  expect((await admin.auth.admin.getUserById(avant.data!.compte_id!)).data.user).toBeNull()
  // Une seconde désactivation, ou un changement de code, ne trouve plus personne d'active.
  expect(await appeler('personnes', { action: 'desactiver', id: jeu.personnes.Ana }, direction)).toEqual({
    statut: 404,
    corps: { erreur: 'introuvable' },
  })
  // L'ancien code d'Ana est de nouveau libre : la direction peut le donner à quelqu'un d'autre.
  expect((await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Elena, code: CODE_ANA }, direction)).statut).toBe(200)
  // La direction ne peut pas se désactiver elle-même.
  expect(await appeler('personnes', { action: 'desactiver', id: jeu.personnes.Direction }, direction)).toEqual({
    statut: 409,
    corps: { erreur: 'soi_meme' },
  })
})

test('premier_compte : accepté quand personnes est vide, 403 dès qu’une personne existe', async () => {
  const interdit = { statut: 403, corps: { erreur: 'interdit' } }
  expect(await appeler('personnes', { action: 'premier_compte', prenom: 'Patronne', code: '924681' })).toEqual(interdit)

  // Vider personnes (les ménages y renvoient).
  for (const t of ['menages', 'personnes'] as const) {
    const r = await admin.from(t).delete().not('id', 'is', null)
    expect(r.error).toBeNull()
  }

  // Deux appels simultanés : un seul premier compte.
  const [a, b] = await Promise.all([
    appeler('personnes', { action: 'premier_compte', prenom: 'Patronne', code: '924681' }),
    appeler('personnes', { action: 'premier_compte', prenom: 'Rivale', code: '813570' }),
  ])
  expect([a.statut, b.statut].sort()).toEqual([200, 403])
  const gagnant = a.statut === 200 ? a : b
  const code = a.statut === 200 ? '924681' : '813570'
  expect(Object.keys(gagnant.corps)).toEqual(['id'])

  const toutes = await admin.from('personnes').select('id, role, active')
  expect(toutes.data).toEqual([{ id: gagnant.corps.id, role: 'direction', active: true }])

  // Elle se connecte et peut créer quelqu'un.
  const patronne = await seConnecter(code)
  expect((await appeler('personnes', { action: 'creer', prenom: 'Lina', role: 'employe' }, patronne)).statut).toBe(200)
  expect(await appeler('personnes', { action: 'premier_compte', prenom: 'Autre', code: '924682' })).toEqual(interdit)
})

test('code déjà pris par quelqu’un d’autre : 409', async () => {
  const direction = await seConnecter(CODE_DIRECTION)
  const pris = { statut: 409, corps: { erreur: 'code_pris' } }
  expect(await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Marta, code: CODE_ANA }, direction)).toEqual(pris)
  expect(await appeler('personnes', { action: 'creer', prenom: 'Lina', role: 'employe', code: CODE_ANA }, direction)).toEqual(pris)
  // Rien n'a bougé : Marta garde sa session, Ana son code, aucune Lina créée.
  expect(await personnesLues(await en('Marta'))).toHaveLength(1)
  expect((await connexion(CODE_ANA, appareil())).statut).toBe(200)
  expect((await admin.from('personnes').select('id').eq('prenom', 'Lina')).data).toEqual([])
})

test('code choisi évident : 400 code_faible (creer, changer_code, premier_compte)', async () => {
  const direction = await seConnecter(CODE_DIRECTION)
  const faible = { statut: 400, corps: { erreur: 'code_faible' } }
  for (const code of ['000000', '123456', '654321', '777777']) {
    expect(await appeler('personnes', { action: 'creer', prenom: 'Lina', role: 'employe', code }, direction)).toEqual(faible)
    expect(await appeler('personnes', { action: 'changer_code', id: jeu.personnes.Marta, code }, direction)).toEqual(faible)
  }
  // Rien n'a bougé : aucune Lina, Marta garde sa session.
  expect((await admin.from('personnes').select('id').eq('prenom', 'Lina')).data).toEqual([])
  expect(await personnesLues(await en('Marta'))).toHaveLength(1)
  // premier_compte, table vidée.
  for (const t of ['menages', 'personnes'] as const) expect((await admin.from(t).delete().not('id', 'is', null)).error).toBeNull()
  expect(await appeler('personnes', { action: 'premier_compte', prenom: 'Patronne', code: '123456' })).toEqual(faible)
  expect((await admin.from('personnes').select('id')).data).toEqual([])
})

describe('réparation du compte Auth à la connexion', () => {
  /** Le bon code ouvre une session qui lit bien Ana, et Ana est reliée à un compte Auth existant. */
  async function connexionRepareAna() {
    const ana = await seConnecter(CODE_ANA)
    expect(await personnesLues(ana)).toEqual([{ id: jeu.personnes.Ana, prenom: 'Ana', role: 'employe', active: true }])
    const ligne = await admin.from('personnes').select('compte_id').eq('id', jeu.personnes.Ana).single()
    expect(ligne.data!.compte_id).not.toBeNull()
    const compte = await admin.auth.admin.getUserById(ligne.data!.compte_id!)
    expect(compte.data.user?.email).toBe(`${jeu.personnes.Ana}${DOMAINE_COMPTES}`)
    return ligne.data!.compte_id!
  }
  async function compteAna(): Promise<string> {
    return (await admin.from('personnes').select('compte_id').eq('id', jeu.personnes.Ana).single()).data!.compte_id!
  }

  test('compte_id null et aucun compte Auth : la connexion recrée et relie le compte', async () => {
    const ancien = await compteAna()
    expect((await admin.from('personnes').update({ compte_id: null }).eq('id', jeu.personnes.Ana)).error).toBeNull()
    expect((await admin.auth.admin.deleteUser(ancien)).error).toBeNull()
    expect(await connexionRepareAna()).not.toBe(ancien)
  })

  test('compte_id null et compte Auth orphelin de même adresse : remplacé, l’ancienne session reste morte', async () => {
    const ancienneSession = await en('Ana')
    const ancien = await compteAna()
    expect((await admin.from('personnes').update({ compte_id: null }).eq('id', jeu.personnes.Ana)).error).toBeNull()
    expect((await admin.auth.admin.getUserById(ancien)).data.user).not.toBeNull() // l'orphelin existe

    const nouveau = await connexionRepareAna()
    expect(nouveau).not.toBe(ancien)
    expect((await admin.auth.admin.getUserById(ancien)).data.user).toBeNull() // orphelin supprimé, pas relié
    expect(await personnesLues(ancienneSession)).toEqual([])
  })

  test('compte Auth supprimé alors que compte_id le visait : la clé étrangère remet null, la connexion répare', async () => {
    const ancien = await compteAna()
    expect((await admin.auth.admin.deleteUser(ancien)).error).toBeNull()
    expect(await compteAna()).toBeNull()
    expect(await connexionRepareAna()).not.toBe(ancien)
  })
})

test('CORS : OPTIONS répond 204 avec les en-têtes attendus, sur les deux fonctions', async () => {
  for (const fonction of ['connexion', 'personnes'] as const) {
    const { statut, entetes } = await preflight(fonction)
    expect(statut, fonction).toBe(204)
    expect(entetes.get('access-control-allow-origin')).toBe('*')
    const permis = (entetes.get('access-control-allow-headers') ?? '').split(',').map((h) => h.trim().toLowerCase())
    expect(permis).toEqual(expect.arrayContaining(['authorization', 'x-client-info', 'apikey', 'content-type']))
    expect(entetes.get('access-control-allow-methods')).toContain('POST')
  }
})

test('etat : premier_compte_possible false quand une personne existe, true quand la table est vide, sans session', async () => {
  // Avec le jeu d'essai (5 personnes) : appel sans session, seulement la clé anon.
  const avant = await appeler('personnes', { action: 'etat' })
  expect(avant).toEqual({ statut: 200, corps: { premier_compte_possible: false } })
  expect(Object.keys(avant.corps)).toEqual(['premier_compte_possible'])

  // Vider personnes avec la clé de service (les ménages y renvoient).
  for (const t of ['menages', 'personnes'] as const) {
    const r = await admin.from(t).delete().not('id', 'is', null)
    expect(r.error).toBeNull()
  }

  const apres = await appeler('personnes', { action: 'etat' })
  expect(apres).toEqual({ statut: 200, corps: { premier_compte_possible: true } })
  expect(Object.keys(apres.corps)).toEqual(['premier_compte_possible'])
})
