// Actions de la journée : terminer, annuler, client présent, signaler, contrôler, renvoyer, déplacer.
// Chaque action passe par une fonction de la base ; on vérifie le code d'erreur, l'état final (lu
// par la clé de service) et les notifications créées (destinataire + texte).
import { beforeEach, expect, test } from 'vitest'
import { decaler } from '../../src/lib/jour'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu } from '../outils'

let jeu: Jeu
beforeEach(async () => {
  jeu = await remettreAZero()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ligne = Record<string, any>

/** Appel d'une fonction de la base ; renvoie le résultat et le code d'erreur (undefined si succès). */
async function appel(c: Client, fonction: string, args: Record<string, unknown>): Promise<{ data: unknown; code?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  return { data: r.data, code: r.error?.code }
}

/** Comme appel, avec le message d'erreur (affiché tel quel par le site pour un P0001). */
async function appelDetaille(c: Client, fonction: string, args: Record<string, unknown>): Promise<{ code?: string; message?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  return { code: r.error?.code, message: r.error?.message }
}

async function ok(c: Client, fonction: string, args: Record<string, unknown>): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  if (r.error) throw new Error(`${fonction} : ${JSON.stringify(r.error)}`)
  return r.data
}

async function menage(id: string): Promise<Ligne> {
  const r = await admin.from('menages').select('*').eq('id', id).single()
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data
}

async function notifications(): Promise<Ligne[]> {
  const r = await admin.from('notifications').select('texte, pour_role, pour_personne, chambre_id').order('cree_a')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data
}

async function activites(): Promise<string[]> {
  const r = await admin.from('activite').select('texte, jour').order('cree_a')
  if (r.error) throw new Error(JSON.stringify(r.error))
  for (const a of r.data) expect(a.jour).toBe(jeu.jour)
  return r.data.map((a) => a.texte)
}

/** Chemin de photo tel que le site le dépose : AAAA-MM-JJ/<chambre>/<uuid>.jpg (jour de l'hôtel). */
const photo = (chambre: string, jour = jeu.jour) => `${jour}/${chambre}/${crypto.randomUUID()}.jpg`

/** Ajoute (clé de service) un ménage et renvoie son id. */
async function ajouterMenage(l: Ligne): Promise<string> {
  const r = await admin.from('menages').insert(l as never).select('id').single()
  if (r.error) throw new Error(JSON.stringify(r.error))
  return (r.data as Ligne).id
}

/** Ordre de la liste d'Ana vu par sa session : numéros de chambre dans l'ordre de rang. */
async function ordreAna(): Promise<string[]> {
  const ana = await en('Ana')
  const r = await ana.from('menages_ordonnes').select('chambre_id, rang').order('rang')
  if (r.error) throw new Error(JSON.stringify(r.error))
  const numero = Object.fromEntries(Object.entries(jeu.chambres).map(([n, id]) => [id, n]))
  return r.data.map((x) => numero[x.chambre_id!])
}

/** Instantané de tout ce que les actions écrivent (clé de service). */
async function etat() {
  const [m, n, a, s] = await Promise.all([
    admin.from('menages').select('*').order('id'),
    admin.from('notifications').select('*').order('id'),
    admin.from('activite').select('*').order('id'),
    admin.from('signalements').select('*').order('id'),
  ])
  return { menages: m.data, notifications: n.data, activite: a.data, signalements: s.data }
}

const parRole = (l: Ligne[]) => l.map((n) => `${n.pour_role}|${n.texte}`).sort()

test('Ana termine la 101 : statut termine, termine_a posé, une ligne d’activité', async () => {
  // Reprise et client présent posés avant : terminer les garde (ils ne comptent que pour une chambre à faire).
  await admin
    .from('menages')
    .update({ reprise_motif: 'Vitres', reprise_a: new Date().toISOString(), client_present_a: new Date().toISOString() })
    .eq('id', jeu.menages['101'])
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })

  const m = await menage(jeu.menages['101'])
  expect(m.statut).toBe('termine')
  expect(m.termine_a).not.toBeNull()
  expect(m.reprise_motif).toBe('Vitres')
  expect(m.reprise_a).not.toBeNull()
  expect(m.client_present_a).not.toBeNull()
  expect(await activites()).toEqual(['Ana a terminé la chambre 101'])
  // Il reste la 102 : pas de notification « toutes ses chambres ».
  expect(await notifications()).toEqual([])
})

const DONNEE_AILLEURS = 'Cette chambre a été donnée à une autre personne.'

test('Ana ne peut pas terminer la 201 de Marta : refus P0001 « donnée à une autre personne », rien ne change', async () => {
  const ana = await en('Ana')
  const r = await appelDetaille(ana, 'terminer', { p_menage: jeu.menages['201'] })
  expect([r.code, r.message]).toEqual(['P0001', DONNEE_AILLEURS])
  const m = await menage(jeu.menages['201'])
  expect(m.statut).toBe('afaire')
  expect(m.termine_a).toBeNull()
  expect(await activites()).toEqual([])
})

test('terminer une ligne d’hier : refusé', async () => {
  const r = await admin
    .from('menages')
    .insert({ jour: decaler(jeu.jour, -1), chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Ana, priorite: 1 })
    .select('id')
    .single()
  if (r.error) throw new Error(JSON.stringify(r.error))
  const ana = await en('Ana')
  expect((await appel(ana, 'terminer', { p_menage: r.data.id })).code).toBe('P0001')
  expect((await menage(r.data.id)).statut).toBe('afaire')
  expect(await activites()).toEqual([])
})

test('terminer deux fois : la seconde ne change pas termine_a', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const premier = (await menage(jeu.menages['101'])).termine_a
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const m = await menage(jeu.menages['101'])
  expect(m.statut).toBe('termine')
  expect(m.termine_a).toBe(premier)
  expect(await activites()).toEqual(['Ana a terminé la chambre 101'])
})

test('annuler_terminer dans la minute : retour à afaire ; après 60 s : refusé', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  await ok(ana, 'annuler_terminer', { p_menage: jeu.menages['101'] })
  let m = await menage(jeu.menages['101'])
  expect(m.statut).toBe('afaire')
  expect(m.termine_a).toBeNull()
  expect(await activites()).toEqual([])

  // Une chambre qui n'est pas terminée ne s'annule pas.
  expect((await appel(ana, 'annuler_terminer', { p_menage: jeu.menages['101'] })).code).toBe('P0001')

  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const ilYaDeuxMinutes = new Date(Date.now() - 120_000).toISOString()
  await admin.from('menages').update({ termine_a: ilYaDeuxMinutes }).eq('id', jeu.menages['101'])
  expect((await appel(ana, 'annuler_terminer', { p_menage: jeu.menages['101'] })).code).toBe('P0001')
  m = await menage(jeu.menages['101'])
  expect(m.statut).toBe('termine')
  expect(new Date(m.termine_a).getTime()).toBe(new Date(ilYaDeuxMinutes).getTime())

  // Marta ne peut pas annuler la chambre d'Ana : elle est à quelqu'un d'autre.
  const marta = await en('Marta')
  const r = await appelDetaille(marta, 'annuler_terminer', { p_menage: jeu.menages['101'] })
  expect([r.code, r.message]).toEqual(['P0001', DONNEE_AILLEURS])
})

test('dernière chambre d’Ana terminée : une notification pour_role direction et une pour controleuse', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  const n = await notifications()
  expect(parRole(n)).toEqual([
    'controleuse|Ana a terminé toutes ses chambres',
    'direction|Ana a terminé toutes ses chambres',
  ])
  expect(n.every((x) => x.pour_personne === null)).toBe(true)

  // La contrôleuse la lit avec sa propre session.
  const sofia = await en('Sofia')
  const lues = await sofia.from('notifications').select('texte')
  expect(lues.data).toEqual([{ texte: 'Ana a terminé toutes ses chambres' }])

  // Annuler la dernière dans la minute retire ces notifications.
  await ok(ana, 'annuler_terminer', { p_menage: jeu.menages['102'] })
  expect(await notifications()).toEqual([])
})

test('client_present true puis false : heure posée puis effacée, 1 notification', async () => {
  const ana = await en('Ana')
  await ok(ana, 'client_present', { p_menage: jeu.menages['101'], p_present: true })
  const pose = (await menage(jeu.menages['101'])).client_present_a
  expect(pose).not.toBeNull()

  // La chambre « client présent » passe en fin de liste des chambres à faire.
  const vue = await ana.from('menages_ordonnes').select('id, rang').order('rang')
  expect(vue.error).toBeNull()
  expect(vue.data).toEqual([
    { id: jeu.menages['102'], rang: 1 },
    { id: jeu.menages['101'], rang: 2 },
  ])

  // Un second « true » ne duplique rien.
  await ok(ana, 'client_present', { p_menage: jeu.menages['101'], p_present: true })
  expect((await menage(jeu.menages['101'])).client_present_a).toBe(pose)

  await ok(ana, 'client_present', { p_menage: jeu.menages['101'], p_present: false })
  expect((await menage(jeu.menages['101'])).client_present_a).toBeNull()

  const n = await notifications()
  expect(parRole(n)).toEqual([
    'controleuse|Client présent, chambre 101 (Ana)',
    'direction|Client présent, chambre 101 (Ana)',
  ])
  expect(n.every((x) => x.chambre_id === jeu.chambres['101'])).toBe(true)

  // Marta ne peut pas le poser sur la chambre d'Ana : elle est à quelqu'un d'autre.
  const marta = await en('Marta')
  const r = await appelDetaille(marta, 'client_present', { p_menage: jeu.menages['101'], p_present: true })
  expect([r.code, r.message]).toEqual(['P0001', DONNEE_AILLEURS])
})

test('signaler sans motif ni photo : refusé ; avec un motif : créé, notification', async () => {
  const ana = await en('Ana')
  const base = { p_chambre: jeu.chambres['101'], p_detail: null, p_photo: null }
  expect((await appel(ana, 'signaler', { ...base, p_motifs: [] })).code).toBe('P0001')
  expect((await appel(ana, 'signaler', { ...base, p_motifs: null, p_photo: '  ' })).code).toBe('P0001')
  // Motif hors de la liste des réglages : refusé.
  expect((await appel(ana, 'signaler', { ...base, p_motifs: ['Inventé'] })).code).toBe('P0001')
  expect(await notifications()).toEqual([])

  const id = await ok(ana, 'signaler', { ...base, p_motifs: ['Ampoule'], p_detail: 'Salle de bain' })
  expect(typeof id).toBe('string')
  const s = await admin.from('signalements').select('*').eq('id', id as string).single()
  expect(s.data).toMatchObject({
    jour: jeu.jour,
    chambre_id: jeu.chambres['101'],
    personne_id: jeu.personnes.Ana,
    motifs: ['Ampoule'],
    detail: 'Salle de bain',
    photo_chemin: null,
  })

  // Photo seule : accepté, la notification le dit.
  await ok(ana, 'signaler', { ...base, p_motifs: [], p_photo: photo(jeu.chambres['101']) })

  expect(parRole(await notifications())).toEqual([
    // Tri par point de code : « (U+00AB) passe après « u ».
    'controleuse|Ana signale un problème, chambre 101 (photo jointe)',
    'controleuse|Ana signale « Ampoule », chambre 101',
    'direction|Ana signale un problème, chambre 101 (photo jointe)',
    'direction|Ana signale « Ampoule », chambre 101',
  ])
  expect(await activites()).toEqual([
    'Ana signale « Ampoule », chambre 101',
    'Ana signale un problème, chambre 101 (photo jointe)',
  ])
})

test('signaler une chambre qui n’est pas à soi aujourd’hui : refusé', async () => {
  const ana = await en('Ana')
  const args = { p_motifs: ['Ampoule'], p_detail: null, p_photo: null }
  expect((await appel(ana, 'signaler', { ...args, p_chambre: jeu.chambres['201'] })).code).toBe('42501')
  expect((await appel(ana, 'signaler', { ...args, p_chambre: jeu.chambres['103'] })).code).toBe('42501')
  const sofia = await en('Sofia')
  expect((await appel(sofia, 'signaler', { ...args, p_chambre: jeu.chambres['101'] })).code).toBe('42501')
  const r = await admin.from('signalements').select('id')
  expect(r.data).toEqual([])
  expect(await notifications()).toEqual([])
})

test('Sofia contrôle la 101 avec 3 : statut controle ; note 0 ou 4 : refusé', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const sofia = await en('Sofia')
  expect((await appel(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 0, p_commentaire: null })).code).toBe('P0001')
  expect((await appel(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 4, p_commentaire: null })).code).toBe('P0001')
  expect((await menage(jeu.menages['101'])).statut).toBe('termine')

  await ok(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 3, p_commentaire: 'Rien à signaler' })
  const m = await menage(jeu.menages['101'])
  expect(m).toMatchObject({ statut: 'controle', note: 3, commentaire: 'Rien à signaler' })
  expect(m.controle_a).not.toBeNull()
  expect(m.termine_a).not.toBeNull()
  expect(await activites()).toEqual(['Ana a terminé la chambre 101', 'Sofia a contrôlé la chambre 101 : 3/3'])
})

test('Sofia modifie un contrôle déjà validé : note et commentaire remplacés', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const sofia = await en('Sofia')
  await ok(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 3, p_commentaire: 'Rien à signaler' })
  const premier = (await menage(jeu.menages['101'])).controle_a
  await ok(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 2, p_commentaire: 'Poussière' })
  const m = await menage(jeu.menages['101'])
  expect(m).toMatchObject({ statut: 'controle', note: 2, commentaire: 'Poussière', controle_a: premier })
  expect((await activites()).at(-1)).toBe('Sofia a modifié le contrôle de la chambre 101 : 2/3')
})

test('contrôler une chambre pas terminée : refusé', async () => {
  const sofia = await en('Sofia')
  expect((await appel(sofia, 'controler', { p_menage: jeu.menages['102'], p_note: 3, p_commentaire: null })).code).toBe('P0001')
  const m = await menage(jeu.menages['102'])
  expect(m.statut).toBe('afaire')
  expect(m.note).toBeNull()
})

test('renvoyer : statut afaire, reprise_motif posé, priorite la plus petite de la personne, notification à Ana', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  const sofia = await en('Sofia')
  await ok(sofia, 'controler', { p_menage: jeu.menages['102'], p_note: 1, p_commentaire: 'Vitres' })
  expect((await appel(sofia, 'renvoyer', { p_menage: jeu.menages['102'], p_motif: '   ' })).code).toBe('P0001')
  await ok(sofia, 'renvoyer', { p_menage: jeu.menages['102'], p_motif: 'Vitres' })

  const m = await menage(jeu.menages['102'])
  expect(m).toMatchObject({ statut: 'afaire', reprise_motif: 'Vitres', termine_a: null, controle_a: null, note: null, commentaire: null })
  expect(m.reprise_a).not.toBeNull()
  expect(m.priorite).toBeLessThan((await menage(jeu.menages['101'])).priorite)

  const n = (await notifications()).filter((x) => x.pour_personne !== null)
  expect(n).toEqual([
    { texte: 'Chambre 102 à reprendre : Vitres', pour_role: null, pour_personne: jeu.personnes.Ana, chambre_id: jeu.chambres['102'] },
  ])
  // Ana la lit, et la 102 passe en tête de sa liste.
  const lues = await ana.from('notifications').select('texte')
  expect(lues.data).toEqual([{ texte: 'Chambre 102 à reprendre : Vitres' }])
  const vue = await ana.from('menages_ordonnes').select('id, rang').order('rang')
  expect(vue.data).toEqual([
    { id: jeu.menages['102'], rang: 1 },
    { id: jeu.menages['101'], rang: 2 },
  ])
  expect((await activites()).at(-1)).toBe('Sofia a renvoyé la chambre 102 : Vitres')

  // Une chambre déjà à faire ne se renvoie pas.
  expect((await appel(sofia, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Vitres' })).code).toBe('P0001')
})

test('Ana tente controler ou renvoyer : 42501', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  expect((await appel(ana, 'controler', { p_menage: jeu.menages['101'], p_note: 3, p_commentaire: null })).code).toBe('42501')
  expect((await appel(ana, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Vitres' })).code).toBe('42501')
  expect((await appel(ana, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 1 })).code).toBe('42501')
  const m = await menage(jeu.menages['101'])
  expect(m.statut).toBe('termine')
  expect(m.note).toBeNull()
  expect(m.priorite).toBe(1)
  expect((await menage(jeu.menages['102'])).priorite).toBe(2)
  expect(await notifications()).toEqual([])
})

test('Direction contrôle et renvoie aussi (droits emboîtés)', async () => {
  const ana = await en('Ana')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  const direction = await en('Direction')
  await ok(direction, 'controler', { p_menage: jeu.menages['101'], p_note: 2, p_commentaire: null })
  expect(await menage(jeu.menages['101'])).toMatchObject({ statut: 'controle', note: 2 })
  await ok(direction, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Poussière' })
  expect(await menage(jeu.menages['101'])).toMatchObject({ statut: 'afaire', reprise_motif: 'Poussière', note: null })
})

test('deplacer_priorite : la 102 passe avant la 101 chez Ana, notification à Ana ; par Sofia : 42501', async () => {
  const sofia = await en('Sofia')
  expect((await appel(sofia, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 1 })).code).toBe('42501')

  const direction = await en('Direction')
  await ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 1 })
  expect((await menage(jeu.menages['102'])).priorite).toBe(1)
  expect((await menage(jeu.menages['101'])).priorite).toBe(2)
  const ana = await en('Ana')
  const vue = await ana.from('menages_ordonnes').select('id, rang').order('rang')
  expect(vue.data).toEqual([
    { id: jeu.menages['102'], rang: 1 },
    { id: jeu.menages['101'], rang: 2 },
  ])

  // Rang hors limites : ramené au dernier. Les notifications d'ordre ne s'empilent pas.
  await ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 99 })
  expect((await menage(jeu.menages['101'])).priorite).toBe(1)
  expect((await menage(jeu.menages['102'])).priorite).toBe(2)
  expect(await notifications()).toEqual([
    {
      texte: 'La direction a changé l’ordre de vos chambres : la 102 passe en n° 2',
      pour_role: null,
      pour_personne: jeu.personnes.Ana,
      chambre_id: jeu.chambres['102'],
    },
  ])
  // Marta n'est pas touchée.
  expect((await menage(jeu.menages['201'])).priorite).toBe(1)
  expect((await activites()).at(-1)).toBe('Direction a placé la chambre 102 en n° 2 chez Ana')
})

// ---------------------------------------------------------------------------------------------
// Relecture, tour 1

test('deplacer_priorite : une chambre ordinaire passe devant une reprise, la vue suit', async () => {
  const ana = await en('Ana')
  const sofia = await en('Sofia')
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  await ok(sofia, 'renvoyer', { p_menage: jeu.menages['102'], p_motif: 'Vitres' })
  expect(await ordreAna()).toEqual(['102', '101'])

  const direction = await en('Direction')
  await ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['101'], p_rang: 1 })
  expect(await ordreAna()).toEqual(['101', '102'])
  expect((await menage(jeu.menages['101'])).priorite).toBe(1)
  expect((await menage(jeu.menages['102'])).priorite).toBe(2)
  expect((await menage(jeu.menages['102'])).reprise_motif).toBe('Vitres')
  const n = (await notifications()).filter((x) => x.texte.startsWith('La direction'))
  expect(n.map((x) => x.texte)).toEqual(['La direction a changé l’ordre de vos chambres : la 101 passe en n° 1'])
})

test('deplacer_priorite : une reprise parmi deux se déplace comme les autres', async () => {
  await ajouterMenage({ jour: jeu.jour, chambre_id: jeu.chambres['103'], type: 'recouche', personne_id: jeu.personnes.Ana, priorite: 3 })
  const ana = await en('Ana')
  const sofia = await en('Sofia')
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  await ok(sofia, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Poussière' })
  await ok(sofia, 'renvoyer', { p_menage: jeu.menages['102'], p_motif: 'Vitres' })
  // La dernière renvoyée passe en tête.
  expect(await ordreAna()).toEqual(['102', '101', '103'])

  const direction = await en('Direction')
  await ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 3 })
  expect(await ordreAna()).toEqual(['101', '103', '102'])
  expect((await notifications()).find((x) => x.texte.startsWith('La direction'))?.texte).toBe(
    'La direction a changé l’ordre de vos chambres : la 102 passe en n° 3',
  )
})

test('deplacer_priorite : chambre « client présent » refusée, les autres se rangent devant elle', async () => {
  await ajouterMenage({ jour: jeu.jour, chambre_id: jeu.chambres['103'], type: 'recouche', personne_id: jeu.personnes.Ana, priorite: 3 })
  const ana = await en('Ana')
  await ok(ana, 'client_present', { p_menage: jeu.menages['101'], p_present: true })
  expect(await ordreAna()).toEqual(['102', '103', '101'])

  const direction = await en('Direction')
  const r = await direction.rpc('deplacer_priorite', { p_menage: jeu.menages['101'], p_rang: 1 })
  expect(r.error?.code).toBe('P0001')
  expect(r.error?.message).toBe('Client présent : la chambre reste en fin de liste')
  expect((await menage(jeu.menages['101'])).priorite).toBe(1)

  // Rang demandé 99 : ramené au dernier rang hors « client présent », annoncé tel quel.
  await ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 99 })
  expect(await ordreAna()).toEqual(['103', '102', '101'])
  expect((await notifications()).find((x) => x.texte.startsWith('La direction'))?.texte).toBe(
    'La direction a changé l’ordre de vos chambres : la 102 passe en n° 2',
  )
  expect((await activites()).at(-1)).toBe('Direction a placé la chambre 102 en n° 2 chez Ana')
})

test('deux « terminer » simultanés sur les deux dernières chambres : une notification par rôle', async () => {
  const ana = await en('Ana')
  await Promise.all([
    ok(ana, 'terminer', { p_menage: jeu.menages['101'] }),
    ok(ana, 'terminer', { p_menage: jeu.menages['102'] }),
  ])
  expect(parRole(await notifications())).toEqual([
    'controleuse|Ana a terminé toutes ses chambres',
    'direction|Ana a terminé toutes ses chambres',
  ])
})

test('reprise terminée puis annulée : de nouveau à faire, avec son motif et sa place', async () => {
  const ana = await en('Ana')
  const sofia = await en('Sofia')
  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  await ok(sofia, 'renvoyer', { p_menage: jeu.menages['102'], p_motif: 'Vitres' })
  const avant = await menage(jeu.menages['102'])

  await ok(ana, 'terminer', { p_menage: jeu.menages['102'] })
  expect(await ordreAna()).toEqual(['101', '102'])
  await ok(ana, 'annuler_terminer', { p_menage: jeu.menages['102'] })
  expect(await menage(jeu.menages['102'])).toEqual(avant)
  expect(await ordreAna()).toEqual(['102', '101'])
})

test('chambre réattribuée par un envoi : Ana a une notification, puis ses 3 actions sur la 101 disent « donnée à une autre personne »', async () => {
  const [ana, direction] = await Promise.all([en('Ana'), en('Direction')])
  await ok(direction, 'preparer', { p_jour: jeu.jour, p_chambre: jeu.chambres['101'], p_choix: 'depart', p_personne: jeu.personnes.Marta })
  await ok(direction, 'envoyer_preparation', { p_jour: jeu.jour })

  // L'écran d'Ana relit sa journée sur cette notification (elle ne reçoit aucun événement de la ligne réattribuée).
  const n = await ana.from('notifications').select('texte, pour_personne')
  expect(n.error).toBeNull()
  expect(n.data).toEqual([{ texte: 'La direction a mis votre liste à jour : 1 chambre à faire', pour_personne: jeu.personnes.Ana }])

  const avant = await etat()
  for (const [fonction, args] of [
    ['terminer', { p_menage: jeu.menages['101'] }],
    ['annuler_terminer', { p_menage: jeu.menages['101'] }],
    ['client_present', { p_menage: jeu.menages['101'], p_present: true }],
  ] as const) {
    const r = await appelDetaille(ana, fonction, args)
    expect([r.code, r.message], fonction).toEqual(['P0001', DONNEE_AILLEURS])
  }
  expect(await etat()).toEqual(avant)
})

test('une ligne d’une autre personne, appelée par la contrôleuse ou la direction : toujours 42501', async () => {
  const [sofia, direction] = await Promise.all([en('Sofia'), en('Direction')])
  const avant = await etat()
  for (const qui of [sofia, direction]) {
    for (const [fonction, args] of [
      ['terminer', { p_menage: jeu.menages['101'] }],
      ['annuler_terminer', { p_menage: jeu.menages['101'] }],
      ['client_present', { p_menage: jeu.menages['101'], p_present: true }],
    ] as const) {
      expect((await appel(qui, fonction, args)).code, fonction).toBe('42501')
    }
  }
  // Ligne inconnue : 42501 aussi (rien ne dit qu'elle existe).
  expect((await appel(await en('Ana'), 'terminer', { p_menage: crypto.randomUUID() })).code).toBe('42501')
  expect(await etat()).toEqual(avant)
})

test('ligne d’hier d’une autre personne : 42501 (seule une ligne du jour dit « donnée à une autre personne »)', async () => {
  const hier = await ajouterMenage({ jour: decaler(jeu.jour, -1), chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Marta, priorite: 1 })
  const ana = await en('Ana')
  expect((await appel(ana, 'terminer', { p_menage: hier })).code).toBe('42501')
})

test('lignes d’hier : chaque action est refusée, rien ne change', async () => {
  const hier = decaler(jeu.jour, -1)
  const afaire = await ajouterMenage({ jour: hier, chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Ana, priorite: 1 })
  const termine = await ajouterMenage({
    jour: hier, chambre_id: jeu.chambres['202'], type: 'depart', personne_id: jeu.personnes.Ana, priorite: 2,
    statut: 'termine', termine_a: new Date().toISOString(),
  })
  const avant = await etat()
  const [ana, sofia, direction] = await Promise.all([en('Ana'), en('Sofia'), en('Direction')])

  expect((await appel(ana, 'annuler_terminer', { p_menage: termine })).code).toBe('P0001')
  expect((await appel(ana, 'client_present', { p_menage: afaire, p_present: true })).code).toBe('P0001')
  expect((await appel(sofia, 'controler', { p_menage: termine, p_note: 3, p_commentaire: null })).code).toBe('P0001')
  expect((await appel(sofia, 'renvoyer', { p_menage: termine, p_motif: 'Vitres' })).code).toBe('P0001')
  expect((await appel(direction, 'deplacer_priorite', { p_menage: afaire, p_rang: 1 })).code).toBe('P0001')
  // La 103 n'est à Ana qu'hier : pas de signalement possible aujourd'hui.
  expect(
    (await appel(ana, 'signaler', { p_chambre: jeu.chambres['103'], p_motifs: ['Ampoule'], p_detail: null, p_photo: null })).code,
  ).toBe('42501')
  expect(await etat()).toEqual(avant)
})

/** Les 7 actions, chacune avec des arguments qui réussiraient pour la bonne personne. */
function lesSeptActions(): [string, Record<string, unknown>][] {
  return [
    ['terminer', { p_menage: jeu.menages['102'] }],
    ['annuler_terminer', { p_menage: jeu.menages['101'] }],
    ['client_present', { p_menage: jeu.menages['102'], p_present: true }],
    ['signaler', { p_chambre: jeu.chambres['102'], p_motifs: ['Ampoule'], p_detail: null, p_photo: null }],
    ['controler', { p_menage: jeu.menages['101'], p_note: 3, p_commentaire: null }],
    ['renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Vitres' }],
    ['deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 1 }],
  ]
}

test('personne désactivée, session encore valide : les 7 actions refusées en 42501, rien ne change', async () => {
  const [ana, sofia, direction] = await Promise.all([en('Ana'), en('Sofia'), en('Direction')])
  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] }) // 101 terminée il y a moins d'une minute
  const r = await admin
    .from('personnes')
    .update({ active: false })
    .in('id', [jeu.personnes.Ana, jeu.personnes.Sofia, jeu.personnes.Direction])
  expect(r.error).toBeNull()
  const avant = await etat()

  const qui: Record<string, Client> = {
    terminer: ana, annuler_terminer: ana, client_present: ana, signaler: ana,
    controler: sofia, renvoyer: sofia, deplacer_priorite: direction,
  }
  for (const [fonction, args] of lesSeptActions()) {
    expect((await appel(qui[fonction], fonction, args)).code, fonction).toBe('42501')
  }
  expect(await etat()).toEqual(avant)
})

test('sans session (anon) : les 7 actions refusées, rien ne change', async () => {
  const avant = await etat()
  const anon = anonyme()
  for (const [fonction, args] of lesSeptActions()) {
    expect((await appel(anon, fonction, args)).code, fonction).toBe('42501')
  }
  expect(await etat()).toEqual(avant)
})

test('photo : seul le chemin du jour et de la chambre est accepté', async () => {
  const ana = await en('Ana')
  const c = jeu.chambres['101']
  const base = { p_chambre: c, p_motifs: [], p_detail: null }
  for (const chemin of [
    'signalements/essai.jpg',
    photo(c, decaler(jeu.jour, -1)),
    photo(jeu.chambres['102']),
    photo(c).replace('.jpg', '.png'),
    `${jeu.jour}/${c}/../${crypto.randomUUID()}.jpg`,
    `x/${photo(c)}`,
  ]) {
    expect((await appel(ana, 'signaler', { ...base, p_photo: chemin })).code, chemin).toBe('P0001')
  }
  const bon = photo(c)
  const id = await ok(ana, 'signaler', { ...base, p_photo: bon })
  expect((await admin.from('signalements').select('photo_chemin').eq('id', id as string).single()).data).toEqual({ photo_chemin: bon })
})

test('longueurs : détail, commentaire et motif de 500 caractères au plus, 10 motifs au plus', async () => {
  const ana = await en('Ana')
  const sofia = await en('Sofia')
  const long = 'x'.repeat(501)
  const s = { p_chambre: jeu.chambres['101'], p_motifs: ['Ampoule'], p_photo: null }
  expect((await appel(ana, 'signaler', { ...s, p_detail: long })).code).toBe('P0001')
  expect((await appel(ana, 'signaler', { ...s, p_detail: null, p_motifs: Array(11).fill('Ampoule') })).code).toBe('P0001')
  await ok(ana, 'signaler', { ...s, p_detail: 'x'.repeat(500) })

  await ok(ana, 'terminer', { p_menage: jeu.menages['101'] })
  expect((await appel(sofia, 'controler', { p_menage: jeu.menages['101'], p_note: 2, p_commentaire: long })).code).toBe('P0001')
  expect((await appel(sofia, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: long })).code).toBe('P0001')
  const m = await menage(jeu.menages['101'])
  expect(m).toMatchObject({ statut: 'termine', note: null, reprise_motif: null })
})

// ---------------------------------------------------------------------------------------------
// Relecture, tour 2

test('terminer (Ana) et deplacer_priorite (Direction) simultanés : ni erreur ni interblocage, état cohérent', async () => {
  const c103 = await ajouterMenage({ jour: jeu.jour, chambre_id: jeu.chambres['103'], type: 'recouche', personne_id: jeu.personnes.Ana, priorite: 3 })
  const lignes = [jeu.menages['101'], jeu.menages['102'], c103]
  const [ana, direction] = await Promise.all([en('Ana'), en('Direction')])

  for (let i = 0; i < 20; i++) {
    // Départ : les trois chambres d'Ana à faire, priorités 1, 2, 3.
    await Promise.all(
      lignes.map((id, k) => admin.from('menages').update({ statut: 'afaire', termine_a: null, priorite: k + 1 }).eq('id', id)),
    )
    const fin = lignes[i % 3]
    const deplacee = lignes[(i + 1) % 3]
    const [t, d] = await Promise.all([
      appel(ana, 'terminer', { p_menage: fin }),
      appel(direction, 'deplacer_priorite', { p_menage: deplacee, p_rang: 1 + (i % 2) * 2 }),
    ])
    expect(t.code, `tour ${i} terminer`).toBeUndefined()
    expect(d.code, `tour ${i} deplacer_priorite`).toBeUndefined()

    expect((await menage(fin)).statut).toBe('termine')
    const r = await ana.from('menages_ordonnes').select('id, statut, priorite, rang').order('rang')
    expect(r.error).toBeNull()
    const afaire = r.data!.filter((m) => m.statut === 'afaire')
    // Les deux chambres restantes ouvrent la liste, rangs 1 et 2, priorités distinctes et croissantes.
    expect(afaire.map((m) => m.rang)).toEqual([1, 2])
    expect(afaire.map((m) => m.id).sort()).toEqual(lignes.filter((id) => id !== fin).sort())
    expect(afaire[0].priorite!).toBeLessThan(afaire[1].priorite!)
    expect(r.data!.at(-1)).toMatchObject({ id: fin, statut: 'termine', rang: 3 })
  }
}, 120_000) // 20 tours d'environ 2 s : avant le correctif, l'interblocage (40P01) sortait vers le 5e tour
