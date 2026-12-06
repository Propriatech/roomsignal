// Historique des jours passés : historique(p_jours) — direction seulement.
// Trois jours passés fabriqués avec la clé de service par-dessus le jeu d'essai (aujourd'hui garde ses 3 ménages) :
//   J-1 : Ana (101 contrôlée 3, 102 terminée après une reprise, 103 restée à faire), Marta (201 et 202 contrôlées 2) ;
//         deux signalements (201 sans photo, puis 101 avec photo).
//   J-2 : Ana (103 contrôlée 2), Elena (A1 et 202 contrôlées 3) ; un signalement sur A1 par Elena.
//         Ensuite Elena est désactivée et A1 retirée : elles doivent apparaître quand même.
//   J-3 : Marta, 101 et 102 restées à faire (aucune fin, aucune note).
//   J-4 : rien ; J-5 : une journée envoyée mais sans aucun ménage → absent.
import { beforeAll, describe, expect, test } from 'vitest'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu } from '../outils'

let jeu: Jeu
let d1: string
let d2: string
let d3: string
let photo: string

/** Jour AAAA-MM-JJ décalé de d jours (calcul en UTC, sans fuseau). */
function decalerJour(jour: string, d: number): string {
  const t = new Date(`${jour}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + d)
  return t.toISOString().slice(0, 10)
}

const a = (jour: string, hhmm: string) => `${jour}T${hhmm}:00Z`

async function inserer(table: string, lignes: Record<string, unknown>[]): Promise<void> {
  // Insertion groupée : PostgREST met null dans toute colonne absente d'une ligne mais présente dans une autre,
  // d'où le statut par défaut posé ici pour les ménages.
  if (table === 'menages') lignes = lignes.map((l) => ({ statut: 'afaire', ...l }))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (admin.from(table as any) as any).insert(lignes)
  if (r.error) throw new Error(`${table} : ${JSON.stringify(r.error)}`)
}

interface Jour {
  jour: string
  departs: number
  recouches: number
  total: number
  faites: number
  controlees: number
  non_faites: number
  fin: string | null
  note_moyenne: number | null
  reprises: number
  personnes: { prenom: string; chambres: number; faites: number; fin: string | null; note_moyenne: number | null }[]
  signalements: { numero: string; motifs: string[]; detail: string | null; photo_chemin: string | null; prenom: string; cree_a: string }[]
}

async function appel(c: Client, args: Record<string, unknown> = {}): Promise<{ data: unknown; code?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)('historique', args)
  return { data: r.data, code: r.error?.code }
}

async function historique(args: Record<string, unknown> = {}): Promise<Jour[]> {
  const r = await appel(await en('Direction'), args)
  if (r.code) throw new Error(`historique : ${r.code}`)
  return r.data as Jour[]
}

const memeInstant = (iso: string | null, attendu: string | null) =>
  iso === null || attendu === null ? iso === attendu : Date.parse(iso) === Date.parse(attendu)

beforeAll(async () => {
  jeu = await remettreAZero()
  d1 = decalerJour(jeu.jour, -1)
  d2 = decalerJour(jeu.jour, -2)
  d3 = decalerJour(jeu.jour, -3)
  const { Ana, Marta, Elena } = jeu.personnes
  const c = jeu.chambres
  photo = `${d1}/${c['101']}/${crypto.randomUUID()}.jpg`

  await inserer('journees', [d1, d2, d3, decalerJour(jeu.jour, -5)].map((jour) => ({ jour, envoyee_a: a(jour, '05:00') })))
  await inserer('menages', [
    // J-1
    { jour: d1, chambre_id: c['101'], type: 'depart', personne_id: Ana, priorite: 1, statut: 'controle', termine_a: a(d1, '08:10'), controle_a: a(d1, '08:30'), note: 3 },
    { jour: d1, chambre_id: c['102'], type: 'recouche', personne_id: Ana, priorite: 2, statut: 'termine', termine_a: a(d1, '09:20'), reprise_motif: 'Vitres', reprise_a: a(d1, '09:00') },
    { jour: d1, chambre_id: c['103'], type: 'recouche', personne_id: Ana, priorite: 3 },
    { jour: d1, chambre_id: c['201'], type: 'depart', personne_id: Marta, priorite: 1, statut: 'controle', termine_a: a(d1, '10:45'), controle_a: a(d1, '11:00'), note: 2 },
    { jour: d1, chambre_id: c['202'], type: 'recouche', personne_id: Marta, priorite: 2, statut: 'controle', termine_a: a(d1, '10:00'), controle_a: a(d1, '11:05'), note: 2 },
    // J-2
    { jour: d2, chambre_id: c['103'], type: 'recouche', personne_id: Ana, priorite: 1, statut: 'controle', termine_a: a(d2, '09:00'), note: 2 },
    { jour: d2, chambre_id: c.A1, type: 'depart', personne_id: Elena, priorite: 1, statut: 'controle', termine_a: a(d2, '11:00'), note: 3 },
    { jour: d2, chambre_id: c['202'], type: 'depart', personne_id: Elena, priorite: 2, statut: 'controle', termine_a: a(d2, '12:00'), note: 3 },
    // J-3
    { jour: d3, chambre_id: c['101'], type: 'recouche', personne_id: Marta, priorite: 1 },
    { jour: d3, chambre_id: c['102'], type: 'recouche', personne_id: Marta, priorite: 2 },
  ])
  await inserer('signalements', [
    { jour: d1, chambre_id: c['101'], personne_id: Ana, motifs: ['Ampoule'], detail: 'Au plafond', photo_chemin: photo, cree_a: a(d1, '08:00') },
    { jour: d1, chambre_id: c['201'], personne_id: Marta, motifs: ['Fuite', 'Dégât'], detail: null, cree_a: a(d1, '07:30') },
    { jour: d2, chambre_id: c.A1, personne_id: Elena, motifs: ['Objet oublié'], detail: 'Montre', cree_a: a(d2, '10:30') },
  ])
  // Depuis : Elena désactivée, A1 retirée.
  expect((await admin.from('personnes').update({ active: false }).eq('id', Elena)).error).toBeNull()
  expect((await admin.from('chambres').update({ active: false }).eq('id', c.A1)).error).toBeNull()
})

describe('historique : contenu', () => {
  test('jours passés avec au moins un ménage, du plus récent au plus ancien ; aujourd’hui et les jours vides absents', async () => {
    const h = await historique()
    expect(h.map((j) => j.jour)).toEqual([d1, d2, d3])
    expect(Object.keys(h[0]).sort()).toEqual(
      ['controlees', 'departs', 'faites', 'fin', 'jour', 'non_faites', 'note_moyenne', 'personnes', 'recouches', 'reprises', 'signalements', 'total'].sort(),
    )
  })

  test('J-1 : totaux, non faites, reprise, note arrondie, fin', async () => {
    const [j] = await historique()
    expect(j).toMatchObject({ departs: 2, recouches: 3, total: 5, faites: 4, controlees: 3, non_faites: 1, reprises: 1, note_moyenne: 2.3 })
    expect(memeInstant(j.fin, a(d1, '10:45'))).toBe(true)
  })

  test('J-1 : par personne, triées par prénom', async () => {
    const [j] = await historique()
    expect(j.personnes.map((p) => p.prenom)).toEqual(['Ana', 'Marta'])
    expect(Object.keys(j.personnes[0]).sort()).toEqual(['chambres', 'faites', 'fin', 'note_moyenne', 'prenom'])
    expect(j.personnes[0]).toMatchObject({ chambres: 3, faites: 2, note_moyenne: 3 })
    expect(memeInstant(j.personnes[0].fin, a(d1, '09:20'))).toBe(true)
    expect(j.personnes[1]).toMatchObject({ chambres: 2, faites: 2, note_moyenne: 2 })
    expect(memeInstant(j.personnes[1].fin, a(d1, '10:45'))).toBe(true)
  })

  test('J-1 : signalements du plus ancien au plus récent, avec numéro, auteur et chemin de photo', async () => {
    const [j] = await historique()
    expect(j.signalements).toHaveLength(2)
    expect(Object.keys(j.signalements[0]).sort()).toEqual(['cree_a', 'detail', 'motifs', 'numero', 'photo_chemin', 'prenom'])
    expect(j.signalements[0]).toMatchObject({ numero: '201', motifs: ['Fuite', 'Dégât'], detail: null, photo_chemin: null, prenom: 'Marta' })
    expect(j.signalements[1]).toMatchObject({ numero: '101', motifs: ['Ampoule'], detail: 'Au plafond', photo_chemin: photo, prenom: 'Ana' })
    expect(memeInstant(j.signalements[1].cree_a, a(d1, '08:00'))).toBe(true)
  })

  test('J-2 : personne désactivée et chambre retirée depuis toujours là ; note 2,67 → 2,7', async () => {
    const j = (await historique())[1]
    expect(j).toMatchObject({ departs: 2, recouches: 1, total: 3, faites: 3, controlees: 3, non_faites: 0, reprises: 0, note_moyenne: 2.7 })
    expect(memeInstant(j.fin, a(d2, '12:00'))).toBe(true)
    expect(j.personnes.map((p) => [p.prenom, p.chambres, p.faites, p.note_moyenne])).toEqual([
      ['Ana', 1, 1, 2],
      ['Elena', 2, 2, 3],
    ])
    expect(j.signalements).toEqual([
      expect.objectContaining({ numero: 'A1', motifs: ['Objet oublié'], detail: 'Montre', photo_chemin: null, prenom: 'Elena' }),
    ])
  })

  test('J-3 : rien de fait → fin et notes nulles, aucun signalement', async () => {
    const j = (await historique())[2]
    expect(j).toMatchObject({ total: 2, faites: 0, controlees: 0, non_faites: 2, reprises: 0, fin: null, note_moyenne: null, signalements: [] })
    expect(j.personnes).toEqual([{ prenom: 'Marta', chambres: 2, faites: 0, fin: null, note_moyenne: null }])
  })
})

describe('historique : nombre de jours', () => {
  test('p_jours = 2 : les deux plus récents ; 0 ou négatif : un seul ; null : 30 par défaut', async () => {
    expect((await historique({ p_jours: 2 })).map((j) => j.jour)).toEqual([d1, d2])
    expect((await historique({ p_jours: 0 })).map((j) => j.jour)).toEqual([d1])
    expect((await historique({ p_jours: -5 })).map((j) => j.jour)).toEqual([d1])
    expect((await historique({ p_jours: null })).map((j) => j.jour)).toEqual([d1, d2, d3])
  })

  test('1000 est ramené à 90 ; sans argument : 30', async () => {
    // Un ménage par jour de J-6 à J-105 : 100 jours de plus (J-4 et J-5 restent sans ménage).
    const lignes = Array.from({ length: 100 }, (_, i) => ({
      jour: decalerJour(jeu.jour, -6 - i),
      chambre_id: jeu.chambres['101'],
      type: 'depart',
      personne_id: jeu.personnes.Ana,
      priorite: 1,
    }))
    await inserer('menages', lignes)
    const h = await historique({ p_jours: 1000 })
    expect(h).toHaveLength(90)
    expect(h[3].jour).toBe(decalerJour(jeu.jour, -6))
    expect(h[89].jour).toBe(decalerJour(jeu.jour, -92))
    expect(await historique()).toHaveLength(30)
    // Nettoyage : on revient aux trois jours.
    const r = await admin.from('menages').delete().lt('jour', decalerJour(jeu.jour, -5))
    expect(r.error).toBeNull()
  })
})

describe('historique : droits', () => {
  test('Ana, Sofia, anon : refusés en 42501, rien renvoyé', async () => {
    for (const c of [await en('Ana'), await en('Sofia'), anonyme()]) {
      const r = await appel(c)
      expect(r.code).toBe('42501')
      expect(r.data).toBeNull()
    }
  })

  test('direction désactivée, session encore valide : refusée en 42501', async () => {
    const direction = await en('Direction')
    expect((await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Direction)).error).toBeNull()
    const r = await appel(direction)
    expect(r.code).toBe('42501')
    expect(r.data).toBeNull()
  })
})

describe('historique : vide', () => {
  test('aucun jour passé : []', async () => {
    await remettreAZero()
    expect(await historique()).toEqual([])
  })
})
