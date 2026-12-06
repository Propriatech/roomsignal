// Préparer la journée (direction seulement) : preparation_du_jour, preparer, annuler_preparation,
// envoyer_preparation. On vérifie le code d'erreur, le message, l'état final lu par la clé de service
// (menages, preparation, journees) et les notifications créées (destinataire + texte).
// Jeu de départ : aujourd'hui ENVOYÉ, 101 départ + 102 recouche pour Ana, 201 recouche pour Marta,
// 103 / 202 / A1 sans ménage. Ordre des chambres : étage (vide en dernier), puis numéro.
import { beforeEach, expect, test } from 'vitest'
import { decaler } from '../../src/lib/jour'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu, type Prenom } from '../outils'

/** « JJ/MM » d'un jour AAAA-MM-JJ, comme dans les textes de la base. */
const jm = (jour: string) => {
  const [, m, j] = jour.split('-')
  return `${j}/${m}`
}

let jeu: Jeu
beforeEach(async () => {
  jeu = await remettreAZero()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ligne = Record<string, any>

async function appel(
  c: Client,
  fonction: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; code?: string; message?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  return { data: r.data, code: r.error?.code, message: r.error?.message }
}

async function ok(c: Client, fonction: string, args: Record<string, unknown>): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  if (r.error) throw new Error(`${fonction} : ${JSON.stringify(r.error)}`)
  return r.data
}

/** Prénom d'un id de personne (null si aucune). */
function prenomDe(id: string | null): Prenom | null {
  if (id === null) return null
  const e = Object.entries(jeu.personnes).find(([, v]) => v === id)
  if (!e) throw new Error(`personne inconnue ${id}`)
  return e[0] as Prenom
}

/** Numéro d'une chambre (chambres créées par un essai comprises). */
async function numeros(): Promise<Map<string, string>> {
  const r = await admin.from('chambres').select('id, numero')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return new Map(r.data.map((c) => [c.id, c.numero]))
}

/** preparation_du_jour lue par la direction, en clair : [numéro, choix, prénom, en attente]. */
async function proposition(jour: string): Promise<[string, string, Prenom | null, boolean][]> {
  const direction = await en('Direction')
  const lignes = (await ok(direction, 'preparation_du_jour', { p_jour: jour })) as Ligne[]
  const n = await numeros()
  return lignes.map((l) => [n.get(l.chambre_id)!, l.choix, prenomDe(l.personne_id), l.en_attente])
}

/** Ménages d'un jour, en clair : numéro → [type, prénom, statut, priorité]. */
async function menages(jour: string): Promise<Record<string, [string, Prenom | null, string, number]>> {
  const r = await admin.from('menages').select('chambre_id, type, personne_id, statut, priorite').eq('jour', jour)
  if (r.error) throw new Error(JSON.stringify(r.error))
  const n = await numeros()
  return Object.fromEntries(
    r.data.map((m) => [n.get(m.chambre_id)!, [m.type, prenomDe(m.personne_id), m.statut, m.priorite]]),
  )
}

async function attente(): Promise<Ligne[]> {
  const r = await admin.from('preparation').select('jour, chambre_id, choix, personne_id').order('jour').order('chambre_id')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data
}

/** Notifications adressées à une personne : [prénom, texte]. */
async function notifications(): Promise<[Prenom | null, string][]> {
  const r = await admin.from('notifications').select('texte, pour_personne').order('cree_a')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data.map((x) => [prenomDe(x.pour_personne), x.texte] as [Prenom | null, string]).sort()
}

async function activites(): Promise<string[]> {
  const r = await admin.from('activite').select('texte').order('cree_a')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data.map((a) => a.texte)
}

/** Instantané de tout ce que ces fonctions peuvent toucher (clé de service). */
async function etat() {
  const [m, p, j, n, a] = await Promise.all([
    admin.from('menages').select('*').order('id'),
    admin.from('preparation').select('*').order('jour').order('chambre_id'),
    admin.from('journees').select('*').order('jour'),
    admin.from('notifications').select('*').order('id'),
    admin.from('activite').select('*').order('id'),
  ])
  return { menages: m.data, preparation: p.data, journees: j.data, notifications: n.data, activite: a.data }
}

const DEPART_AUJOURDHUI = (): Record<string, [string, Prenom | null, string, number]> => ({
  '101': ['depart', 'Ana', 'afaire', 1],
  '102': ['recouche', 'Ana', 'afaire', 2],
  '201': ['recouche', 'Marta', 'afaire', 1],
})

test('jour déjà envoyé, sans attente : reflète menages, en_attente partout false', async () => {
  expect(await proposition(jeu.jour)).toEqual([
    ['101', 'depart', 'Ana', false],
    ['102', 'recouche', 'Ana', false],
    ['103', 'rien', null, false],
    ['201', 'recouche', 'Marta', false],
    ['202', 'rien', null, false],
    ['A1', 'rien', null, false],
  ])
})

test('preparer(101 → Elena) puis (101 → Ana, sa valeur d’origine) : aucune ligne en attente ne reste', async () => {
  const direction = await en('Direction')
  const c101 = jeu.chambres['101']
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: c101, p_choix: 'depart', p_personne: jeu.personnes.Elena })
  expect(await attente()).toEqual([{ jour: jeu.jour, chambre_id: c101, choix: 'depart', personne_id: jeu.personnes.Elena }])
  expect((await proposition(jeu.jour))[0]).toEqual(['101', 'depart', 'Elena', true])

  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: c101, p_choix: 'depart', p_personne: jeu.personnes.Ana })
  expect(await attente()).toEqual([])
  expect((await proposition(jeu.jour))[0]).toEqual(['101', 'depart', 'Ana', false])

  // « rien » sur une chambre sans ménage d'un jour envoyé : identique, rien n'est gardé ;
  // une personne donnée avec « rien » est ignorée.
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'rien', p_personne: jeu.personnes.Ana })
  expect(await attente()).toEqual([])
  // « rien » sur une chambre à faire : gardé, sans personne.
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'rien', p_personne: jeu.personnes.Ana })
  expect(await attente()).toEqual([{ jour: jeu.jour, chambre_id: jeu.chambres['102'], choix: 'rien', personne_id: null }])
})

test('tant que rien n’est envoyé, Ana lit toujours ses 2 ménages et 0 notification', async () => {
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'rien', p_personne: null })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'recouche', p_personne: jeu.personnes.Ana })

  const ana = await en('Ana')
  const lus = await ana.from('menages').select('id').order('priorite')
  expect(lus.error).toBeNull()
  expect(lus.data!.map((m) => m.id)).toEqual([jeu.menages['101'], jeu.menages['102']])
  expect(await notifications()).toEqual([])
  expect(await menages(jeu.jour)).toEqual(DEPART_AUJOURDHUI())
})

test('envoyer : 101 passe à Marta ; 1 notification pour Ana, 1 pour Marta, 0 pour Elena ; renvoie 2', async () => {
  const direction = await en('Direction')
  const avant = (await admin.from('journees').select('envoyee_a').eq('jour', jeu.jour).single()).data!.envoyee_a
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(2)

  // Même ligne (même id), réattribuée, placée après la 201 de Marta.
  expect(await menages(jeu.jour)).toEqual({
    '101': ['depart', 'Marta', 'afaire', 2],
    '102': ['recouche', 'Ana', 'afaire', 2],
    '201': ['recouche', 'Marta', 'afaire', 1],
  })
  const m101 = await admin.from('menages').select('id').eq('jour', jeu.jour).eq('chambre_id', jeu.chambres['101']).single()
  expect(m101.data!.id).toBe(jeu.menages['101'])
  expect(await notifications()).toEqual([
    ['Ana', 'La direction a mis votre liste à jour : 1 chambre à faire'],
    ['Marta', 'La direction a mis votre liste à jour : 2 chambres à faire'],
  ])
  expect(await attente()).toEqual([])
  const apres = (await admin.from('journees').select('envoyee_a').eq('jour', jeu.jour).single()).data!.envoyee_a
  expect(new Date(apres!).getTime()).toBeGreaterThanOrEqual(new Date(avant!).getTime())
  expect(await activites()).toEqual(['La direction a envoyé la liste du jour'])
  expect((await proposition(jeu.jour)).every(([, , , a]) => a === false)).toBe(true)

  // Second envoi : 102 → rien (ligne effacée), 201 change de type ; la notification de liste
  // précédente de chaque personne est remplacée, Elena n'est toujours pas concernée.
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'rien', p_personne: null })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['201'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(2)
  expect(await menages(jeu.jour)).toEqual({
    '101': ['depart', 'Marta', 'afaire', 2],
    '201': ['depart', 'Marta', 'afaire', 1],
  })
  expect(await notifications()).toEqual([
    ['Ana', 'Vous n’avez plus de chambre à faire aujourd’hui'],
    ['Marta', 'La direction a mis votre liste à jour : 2 chambres à faire'],
  ])
  // Envoyer sans rien en attente sur un jour déjà envoyé : renvoie 0 et n'écrit rien
  // (ni activité, ni heure d'envoi, ni notification).
  const fige = await etat()
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(0)
  expect(await etat()).toEqual(fige)
})

test('ligne à faire réattribuée : reprise_motif, reprise_a et client_present_a sont gardés', async () => {
  const quand = new Date(Date.now() - 60_000).toISOString()
  const r = await admin
    .from('menages')
    .update({ reprise_motif: 'Poussière', reprise_a: quand, client_present_a: quand })
    .eq('id', jeu.menages['101'])
  expect(r.error).toBeNull()
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(2)
  const m = await admin.from('menages').select('*').eq('id', jeu.menages['101']).single()
  expect(m.data).toMatchObject({ personne_id: jeu.personnes.Elena, type: 'depart', statut: 'afaire', priorite: 1, reprise_motif: 'Poussière' })
  expect(new Date(m.data!.reprise_a!).getTime()).toBe(new Date(quand).getTime())
  expect(new Date(m.data!.client_present_a!).getTime()).toBe(new Date(quand).getTime())
})

test('jour envoyé : ligne à faire d’une personne désactivée proposée sans personne, en attente ; ligne faite gardée', async () => {
  await admin.from('menages').update({ statut: 'termine', termine_a: new Date().toISOString() }).eq('id', jeu.menages['101'])
  await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Ana)
  expect(await proposition(jeu.jour)).toEqual([
    ['101', 'depart', 'Ana', false],
    ['102', 'recouche', null, true],
    ['103', 'rien', null, false],
    ['201', 'recouche', 'Marta', false],
    ['202', 'rien', null, false],
    ['A1', 'rien', null, false],
  ])
  // L'envoi refuse tant que la 102 n'est pas réattribuée ; réattribuée, il passe.
  const direction = await en('Direction')
  const avant = await etat()
  const r = await appel(direction, 'envoyer_preparation', { p_jour: jeu.jour })
  expect([r.code, r.message]).toEqual(['P0001', 'La chambre 102 n’a personne : choisissez qui la fait.'])
  expect(await etat()).toEqual(avant)
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'recouche', p_personne: jeu.personnes.Marta })
  // Ana (désactivée) n'est pas prévenue ; Marta l'est.
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(1)
  expect(await menages(jeu.jour)).toEqual({
    '101': ['depart', 'Ana', 'termine', 1],
    '102': ['recouche', 'Marta', 'afaire', 2],
    '201': ['recouche', 'Marta', 'afaire', 1],
  })
})

test('chambre retirée après l’envoi de demain : sa ligne de demain disparaît (retrait, ou nouvel envoi)', async () => {
  const demain = decaler(jeu.jour, 1)
  const direction = await en('Direction')
  // Demain : 102 reprise en recouche pour Ana.
  await ok(direction, 'envoyer_preparation', { p_jour: demain })
  expect((await menages(demain))['102']).toEqual(['recouche', 'Ana', 'afaire', 1])
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['102'] })
  expect((await menages(demain))['102']).toBeUndefined()
  expect((await menages(jeu.jour))['102']).toBeUndefined()

  // Orpheline créée directement (chambre 103 retirée, ligne demain gardée) : un nouvel envoi l'efface.
  await admin.from('chambres').update({ active: false }).eq('id', jeu.chambres['103'])
  const o = await admin
    .from('menages')
    .insert({ jour: demain, chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Elena, priorite: 1 })
  expect(o.error).toBeNull()
  expect(await ok(direction, 'envoyer_preparation', { p_jour: demain })).toBe(1) // Elena : « plus de chambre demain »
  expect((await menages(demain))['103']).toBeUndefined()
  expect(Object.keys(await menages(demain)).sort()).toEqual(['201'])

  // Orpheline aujourd'hui : effacée par l'envoi, la personne est prévenue.
  const p = await admin
    .from('menages')
    .insert({ jour: jeu.jour, chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Elena, priorite: 1 })
  expect(p.error).toBeNull()
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(1)
  expect((await menages(jeu.jour))['103']).toBeUndefined()
  expect(await notifications()).toEqual([
    ['Ana', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
    ['Elena', 'Vous n’avez plus de chambre à faire aujourd’hui'],
    ['Elena', `Vous n’avez plus de chambre à faire demain (${jm(demain)})`],
    ['Marta', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
  ])
})

test('pas plus de 60 jours à l’avance : J+60 accepté, J+61 refusé par les 4 fonctions', async () => {
  const j60 = decaler(jeu.jour, 60)
  const j61 = decaler(jeu.jour, 61)
  const direction = await en('Direction')
  await ok(direction, 'preparation_du_jour', { p_jour: j60 })
  await ok(direction, 'preparer', { p_jour: j60, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  await ok(direction, 'annuler_preparation', { p_jour: j60 })
  await ok(direction, 'envoyer_preparation', { p_jour: j60 })
  expect((await admin.from('journees').select('jour').eq('jour', j60)).data).toHaveLength(1)

  const avant = await etat()
  const appels: [string, Record<string, unknown>][] = [
    ['preparation_du_jour', { p_jour: j61 }],
    ['preparer', { p_jour: j61, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Elena }],
    ['annuler_preparation', { p_jour: j61 }],
    ['envoyer_preparation', { p_jour: j61 }],
  ]
  for (const [fonction, args] of appels) {
    const r = await appel(direction, fonction, args)
    expect([r.code, r.message], fonction).toEqual(['P0001', 'On ne peut pas préparer plus de 60 jours à l’avance.'])
  }
  expect(await etat()).toEqual(avant)
})

test('annuler_preparation : l’attente disparaît, menages inchangé', async () => {
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'recouche', p_personne: jeu.personnes.Marta })
  const demain = decaler(jeu.jour, 1)
  await ok(direction, 'preparer', { p_jour: demain, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  const avant = await etat()
  expect(avant.preparation).toHaveLength(3)

  await ok(direction, 'annuler_preparation', { p_jour: jeu.jour })
  const apres = await etat()
  expect(apres.menages).toEqual(avant.menages)
  expect(apres.journees).toEqual(avant.journees)
  expect(apres.notifications).toEqual([])
  // Seule l'attente de demain reste.
  expect(await attente()).toEqual([{ jour: demain, chambre_id: jeu.chambres['103'], choix: 'depart', personne_id: jeu.personnes.Marta }])
  expect((await proposition(jeu.jour)).every(([, , , a]) => a === false)).toBe(true)

  // Demain jamais envoyé : annuler revient à la reprise de la veille.
  await ok(direction, 'annuler_preparation', { p_jour: demain })
  expect(await attente()).toEqual([])
  expect((await proposition(demain)).find(([n]) => n === '103')).toEqual(['103', 'rien', null, true])
})

test('demain jamais préparé : 101 (départ aujourd’hui) → rien ; 102 (recouche) → recouche avec Ana ; 103 → rien', async () => {
  const demain = decaler(jeu.jour, 1)
  expect(await proposition(demain)).toEqual([
    ['101', 'rien', null, true],
    ['102', 'recouche', 'Ana', true],
    ['103', 'rien', null, true],
    ['201', 'recouche', 'Marta', true],
    ['202', 'rien', null, true],
    ['A1', 'rien', null, true],
  ])
  // La reprise vient du dernier jour ENVOYÉ : un jour préparé mais pas envoyé ne compte pas,
  // et une personne désactivée depuis n'est pas reprise.
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: demain, p_chambre: jeu.chambres['102'], p_choix: 'rien', p_personne: null })
  await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Marta)
  const apresDemain = decaler(jeu.jour, 2)
  const p = await proposition(apresDemain)
  expect(p.find(([n]) => n === '102')).toEqual(['102', 'recouche', 'Ana', true])
  expect(p.find(([n]) => n === '201')).toEqual(['201', 'recouche', null, true])
})

test('envoyer demain : lignes créées, chacun prévenu une fois, Ana lit sa liste de demain sans pouvoir y toucher', async () => {
  const demain = decaler(jeu.jour, 1)
  const direction = await en('Direction')
  // Ana : 102 reprise en recouche + 101 en départ ; Elena : 103 en départ.
  await ok(direction, 'preparer', { p_jour: demain, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Ana })
  await ok(direction, 'preparer', { p_jour: demain, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: demain })).toBe(3)

  // Départs avant recouches pour chaque personne.
  expect(await menages(demain)).toEqual({
    '101': ['depart', 'Ana', 'afaire', 1],
    '102': ['recouche', 'Ana', 'afaire', 2],
    '103': ['depart', 'Elena', 'afaire', 1],
    '201': ['recouche', 'Marta', 'afaire', 1],
  })
  expect(await menages(jeu.jour)).toEqual(DEPART_AUJOURDHUI())
  const j = await admin.from('journees').select('envoyee_a').eq('jour', demain).single()
  expect(j.data!.envoyee_a).not.toBeNull()
  expect(await attente()).toEqual([])
  expect(await notifications()).toEqual([
    ['Ana', `Votre liste de demain (${jm(demain)}) est prête : 2 chambres à faire`],
    ['Elena', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
    ['Marta', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
  ])
  const [, mois, jj] = demain.split('-')
  expect(await activites()).toEqual([`La direction a envoyé la liste de demain (${jj}/${mois})`])
  expect((await proposition(demain)).every(([, , , a]) => a === false)).toBe(true)

  // Ana lit ses lignes d'aujourd'hui ET de demain, jamais celles des autres.
  const ana = await en('Ana')
  const lus = await ana.from('menages').select('id, jour, personne_id')
  expect(lus.error).toBeNull()
  expect(lus.data!.map((m) => m.jour).sort()).toEqual([jeu.jour, jeu.jour, demain, demain])
  expect(lus.data!.every((m) => m.personne_id === jeu.personnes.Ana)).toBe(true)

  // … mais ne peut rien y faire avant le jour même.
  const deDemain = lus.data!.find((m) => m.jour === demain)!
  for (const [fonction, args] of [
    ['terminer', { p_menage: deDemain.id }],
    ['client_present', { p_menage: deDemain.id, p_present: true }],
  ] as const) {
    const r = await appel(ana, fonction, args)
    expect(r.code, fonction).toBe('P0001')
  }
  const apres = await admin.from('menages').select('statut, client_present_a').eq('id', deDemain.id).single()
  expect(apres.data).toEqual({ statut: 'afaire', client_present_a: null })

  // La contrôleuse ne lit toujours que le jour.
  const sofia = await en('Sofia')
  const vus = await sofia.from('menages').select('jour')
  expect(vus.data!.every((m) => m.jour === jeu.jour)).toBe(true)

  // Second envoi du même soir, liste d'Ana changée : sa notification est REMPLACÉE, les autres restent.
  await ok(direction, 'preparer', { p_jour: demain, p_chambre: jeu.chambres['101'], p_choix: 'rien', p_personne: null })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: demain })).toBe(1)
  expect(await notifications()).toEqual([
    ['Ana', `La direction a mis à jour votre liste de demain (${jm(demain)}) : 1 chambre à faire`],
    ['Elena', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
    ['Marta', `Votre liste de demain (${jm(demain)}) est prête : 1 chambre à faire`],
  ])
})

test('envoyer après-demain : personne n’est prévenu, les employés ne lisent pas ces lignes', async () => {
  const j2 = decaler(jeu.jour, 2)
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: j2, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Ana })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: j2 })).toBe(0)
  expect(await notifications()).toEqual([])
  const ana = await en('Ana')
  const lus = await ana.from('menages').select('jour')
  expect(lus.data!.every((m) => m.jour === jeu.jour)).toBe(true)
})

test('préparer J+1 et J+2 séparément : deux attentes indépendantes', async () => {
  const j1 = decaler(jeu.jour, 1)
  const j2 = decaler(jeu.jour, 2)
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: j1, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  await ok(direction, 'preparer', { p_jour: j2, p_chambre: jeu.chambres['202'], p_choix: 'recouche', p_personne: jeu.personnes.Marta })

  const p1 = await proposition(j1)
  const p2 = await proposition(j2)
  expect(p1.find(([n]) => n === '103')).toEqual(['103', 'depart', 'Elena', true])
  expect(p1.find(([n]) => n === '202')).toEqual(['202', 'rien', null, true])
  expect(p2.find(([n]) => n === '103')).toEqual(['103', 'rien', null, true])
  expect(p2.find(([n]) => n === '202')).toEqual(['202', 'recouche', 'Marta', true])

  // Envoyer J+1 : J+2 garde son attente et reprend désormais de J+1 (dernier jour envoyé avant lui).
  await ok(direction, 'preparer', { p_jour: j1, p_chambre: jeu.chambres['A1'], p_choix: 'recouche', p_personne: jeu.personnes.Elena })
  await ok(direction, 'envoyer_preparation', { p_jour: j1 })
  expect(await attente()).toEqual([{ jour: j2, chambre_id: jeu.chambres['202'], choix: 'recouche', personne_id: jeu.personnes.Marta }])
  const p2b = await proposition(j2)
  expect(p2b.find(([n]) => n === '202')).toEqual(['202', 'recouche', 'Marta', true])
  expect(p2b.find(([n]) => n === 'A1')).toEqual(['A1', 'recouche', 'Elena', true])
  expect(p2b.find(([n]) => n === '103')).toEqual(['103', 'rien', null, true])
})

test('toute première journée d’un hôtel neuf : tout en rien, envoi possible après choix', async () => {
  expect((await admin.from('menages').delete().not('id', 'is', null)).error).toBeNull()
  expect((await admin.from('journees').delete().not('jour', 'is', null)).error).toBeNull()
  expect(await proposition(jeu.jour)).toEqual([
    ['101', 'rien', null, true],
    ['102', 'rien', null, true],
    ['103', 'rien', null, true],
    ['201', 'rien', null, true],
    ['202', 'rien', null, true],
    ['A1', 'rien', null, true],
  ])
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'recouche', p_personne: jeu.personnes.Ana })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'depart', p_personne: jeu.personnes.Ana })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['201'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(2)
  expect(await menages(jeu.jour)).toEqual({
    '101': ['recouche', 'Ana', 'afaire', 2],
    '102': ['depart', 'Ana', 'afaire', 1],
    '201': ['depart', 'Marta', 'afaire', 1],
  })
  expect(await notifications()).toEqual([
    ['Ana', 'Votre liste du jour est prête : 2 chambres à faire'],
    ['Marta', 'Votre liste du jour est prête : 1 chambre à faire'],
  ])
  expect(await activites()).toEqual(['La direction a envoyé la liste du jour'])
  expect(await attente()).toEqual([])
})

test('envoyer un jour passé : refusé', async () => {
  const hier = decaler(jeu.jour, -1)
  const direction = await en('Direction')
  // Une attente d'hier (laissée là) : ni envoyée, ni modifiable.
  await admin.from('preparation').insert({ jour: hier, chambre_id: jeu.chambres['103'], choix: 'depart', personne_id: jeu.personnes.Ana })
  const avant = await etat()
  let r = await appel(direction, 'envoyer_preparation', { p_jour: hier })
  expect([r.code, r.message]).toEqual(['P0001', 'Ce jour est passé : il ne se prépare plus.'])
  r = await appel(direction, 'envoyer_preparation', { p_jour: null })
  expect([r.code, r.message]).toEqual(['P0001', 'Jour manquant.'])
  r = await appel(direction, 'preparer', { p_jour: hier, p_chambre: jeu.chambres['101'], p_choix: 'rien', p_personne: null })
  expect([r.code, r.message]).toEqual(['P0001', 'Ce jour est passé : il ne se prépare plus.'])
  expect(await etat()).toEqual(avant)
})

test('preparer : chambre inconnue ou retirée, personne inactive ou pas employée, choix vide : refusé', async () => {
  const direction = await en('Direction')
  await admin.from('chambres').update({ active: false }).eq('id', jeu.chambres['202'])
  await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Elena)
  const base = { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: jeu.personnes.Ana }
  const avant = await etat()
  const cas: [Record<string, unknown>, string][] = [
    [{ p_chambre: crypto.randomUUID() }, 'Chambre introuvable.'],
    [{ p_chambre: jeu.chambres['202'] }, 'Cette chambre est retirée.'],
    [{ p_personne: jeu.personnes.Elena }, 'Cette personne ne peut pas recevoir de chambre.'],
    [{ p_personne: jeu.personnes.Sofia }, 'Cette personne ne peut pas recevoir de chambre.'],
    [{ p_personne: jeu.personnes.Direction }, 'Cette personne ne peut pas recevoir de chambre.'],
    [{ p_personne: crypto.randomUUID() }, 'Cette personne ne peut pas recevoir de chambre.'],
    [{ p_choix: null }, 'Choisissez départ, recouche ou rien.'],
  ]
  for (const [changement, message] of cas) {
    const r = await appel(direction, 'preparer', { ...base, ...changement })
    expect([r.code, r.message], JSON.stringify(changement)).toEqual(['P0001', message])
  }
  expect(await etat()).toEqual(avant)
  // Retirée : absente de la proposition.
  expect((await proposition(jeu.jour)).map(([n]) => n)).toEqual(['101', '102', '103', '201', 'A1'])
})

test('choix rien sur une chambre déjà terminée : preparer refuse', async () => {
  const maintenant = new Date().toISOString()
  await admin.from('menages').update({ statut: 'termine', termine_a: maintenant }).eq('id', jeu.menages['101'])
  await admin
    .from('menages')
    .update({ statut: 'controle', termine_a: maintenant, controle_a: maintenant, note: 3 })
    .eq('id', jeu.menages['201'])
  const direction = await en('Direction')
  const avant = await etat()
  const cas: [string, string, string | null][] = [
    ['101', 'rien', null],
    ['101', 'recouche', jeu.personnes.Ana],
    ['101', 'depart', jeu.personnes.Marta],
    ['201', 'rien', null],
    ['201', 'recouche', jeu.personnes.Elena],
  ]
  for (const [numero, choix, personne] of cas) {
    const r = await appel(direction, 'preparer', {
      p_jour: jeu.jour, p_chambre: jeu.chambres[numero as '101'], p_choix: choix, p_personne: personne,
    })
    expect([r.code, r.message], `${numero} ${choix}`).toEqual(['P0001', `La chambre ${numero} est déjà faite : elle reste telle quelle.`])
  }
  // Le même choix que la ligne faite : accepté, rien n'est mis en attente.
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Ana })
  expect(await etat()).toEqual(avant)
})

test('course : Ana termine la 102 après que la direction l’a mise en attente à rien ; envoyer garde la ligne terminée', async () => {
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['102'], p_choix: 'rien', p_personne: null })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'recouche', p_personne: jeu.personnes.Marta })
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const avant = await admin.from('menages').select('*').order('id')

  // Les deux lignes sont faites : ni effacée, ni réattribuée, ni changée de type. Personne n'est prévenu.
  expect(await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })).toBe(0)
  expect((await admin.from('menages').select('*').order('id')).data).toEqual(avant.data)
  expect(await menages(jeu.jour)).toEqual({
    '101': ['depart', 'Ana', 'termine', 1],
    '102': ['recouche', 'Ana', 'termine', 2],
    '201': ['recouche', 'Marta', 'afaire', 1],
  })
  expect(await attente()).toEqual([])
  expect((await notifications()).filter(([p]) => p !== null)).toEqual([])
})

test('chambre recouche ou départ sans personne : envoyer refuse et nomme la chambre', async () => {
  const direction = await en('Direction')
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Elena })
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'depart', p_personne: null })
  let avant = await etat()
  let r = await appel(direction, 'envoyer_preparation', { p_jour: jeu.jour })
  expect([r.code, r.message]).toEqual(['P0001', 'La chambre 103 n’a personne : choisissez qui la fait.'])
  expect(await etat()).toEqual(avant)

  // Personne désactivée entre la préparation et l'envoi.
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'recouche', p_personne: jeu.personnes.Marta })
  await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Elena)
  avant = await etat()
  r = await appel(direction, 'envoyer_preparation', { p_jour: jeu.jour })
  expect([r.code, r.message]).toEqual(['P0001', 'La personne prévue pour la chambre 101 n’est plus active.'])
  expect(await etat()).toEqual(avant)

  // Reprise de la veille d'une personne désactivée : sans personne, refusée aussi.
  const demain = decaler(jeu.jour, 1)
  await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Marta)
  r = await appel(direction, 'envoyer_preparation', { p_jour: demain })
  expect([r.code, r.message]).toEqual(['P0001', 'La chambre 201 n’a personne : choisissez qui la fait.'])
  expect(await etat()).toEqual(avant)
})

test('une chambre créée par creer_chambres apparaît dans preparation_du_jour en rien, sans personne', async () => {
  const direction = await en('Direction')
  await ok(direction, 'creer_chambres', { p_nombre: 1, p_premier: 301, p_etage: 3, p_type: jeu.types.Suite })
  // Ordre naturel des numéros dans un étage : 99 avant 101, 1001 après 103.
  await ok(direction, 'creer_chambres', { p_nombre: 1, p_premier: 99, p_etage: 1, p_type: jeu.types.Simple })
  await ok(direction, 'creer_chambres', { p_nombre: 1, p_premier: 1001, p_etage: 1, p_type: jeu.types.Simple })
  expect(await proposition(jeu.jour)).toEqual([
    ['99', 'rien', null, false],
    ['101', 'depart', 'Ana', false],
    ['102', 'recouche', 'Ana', false],
    ['103', 'rien', null, false],
    ['1001', 'rien', null, false],
    ['201', 'recouche', 'Marta', false],
    ['202', 'rien', null, false],
    ['301', 'rien', null, false],
    ['A1', 'rien', null, false],
  ])
  // Demain (reprise d'aujourd'hui, où elle n'a pas de ligne) : rien aussi.
  expect((await proposition(decaler(jeu.jour, 1))).find(([n]) => n === '301')).toEqual(['301', 'rien', null, true])
})

/** Les 4 fonctions, chacune avec des arguments qui réussiraient pour la direction. */
async function lesQuatreFonctions(): Promise<[string, Record<string, unknown>][]> {
  const demain = decaler(jeu.jour, 1)
  const p = await admin
    .from('preparation')
    .insert({ jour: demain, chambre_id: jeu.chambres['103'], choix: 'depart', personne_id: jeu.personnes.Elena })
  if (p.error) throw new Error(JSON.stringify(p.error))
  return [
    ['preparation_du_jour', { p_jour: jeu.jour }],
    ['preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Marta }],
    ['annuler_preparation', { p_jour: demain }],
    ['envoyer_preparation', { p_jour: demain }],
  ]
}

test('toutes ces fonctions par Ana ou Sofia : 42501', async () => {
  const fonctions = await lesQuatreFonctions()
  const [ana, sofia] = await Promise.all([en('Ana'), en('Sofia')])
  const avant = await etat()
  for (const [qui, c] of [['Ana', ana], ['Sofia', sofia]] as const) {
    for (const [fonction, args] of fonctions) {
      const r = await appel(c, fonction, args)
      expect([r.code, r.message], `${qui} ${fonction}`).toEqual(['42501', 'Réservé à la direction.'])
    }
  }
  expect(await etat()).toEqual(avant)
})

test('sans session (anon) : les 4 fonctions refusées, rien ne change', async () => {
  const fonctions = await lesQuatreFonctions()
  const avant = await etat()
  const anon = anonyme()
  for (const [fonction, args] of fonctions) {
    expect((await appel(anon, fonction, args)).code, fonction).toBe('42501')
  }
  expect(await etat()).toEqual(avant)
})

test('direction désactivée, session encore valide : les 4 fonctions refusées en 42501, rien ne change', async () => {
  const fonctions = await lesQuatreFonctions()
  const direction = await en('Direction')
  const r = await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Direction)
  expect(r.error).toBeNull()
  const avant = await etat()
  for (const [fonction, args] of fonctions) {
    const x = await appel(direction, fonction, args)
    expect([x.code, x.message], fonction).toEqual(['42501', 'Réservé à la direction.'])
  }
  expect(await etat()).toEqual(avant)
})
