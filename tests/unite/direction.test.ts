import { describe, expect, it } from 'vitest'
import {
  appliquerOrdre,
  avancementGlobal,
  avancementParPersonne,
  deplacerDansListe,
  grouperAFaire,
  indexDepot,
  rangDepot,
  rangFleche,
} from '@/ecrans/direction/regles'
import type { MenageEcran } from '@/lib/ordre'

// Fabrique une ligne d'essai : seuls les champs utiles changent d'un essai à l'autre.
function ligne(id: string, champs: Partial<MenageEcran> = {}): MenageEcran {
  return {
    id,
    jour: '2026-12-02',
    chambre_id: `ch-${id}`,
    numero: id,
    etage: 1,
    type_chambre: 'Double',
    personne_id: 'ana',
    type: 'recouche',
    statut: 'afaire',
    priorite: 1,
    termine_a: null,
    controle_a: null,
    note: null,
    commentaire: null,
    reprise_motif: null,
    reprise_a: null,
    client_present_a: null,
    ...champs,
  }
}
const ids = (liste: { id: string }[]) => liste.map((m) => m.id)
const PRESENT = '2026-12-02T09:12:00+00:00'

describe('grouperAFaire', () => {
  const menages = [
    ligne('a3', { priorite: 3 }),
    ligne('a1', { priorite: 1, client_present_a: PRESENT }),
    ligne('a2', { priorite: 2 }),
    ligne('a0', { priorite: 0, statut: 'termine', termine_a: PRESENT }),
    ligne('s1', { personne_id: 'sofia', priorite: 1 }),
    ligne('m1', { personne_id: 'marta', priorite: 1, statut: 'controle' }),
  ]

  it('une entrée par personne qui a des chambres à faire, dans l’ordre des noms', () => {
    const noms: Record<string, string> = { ana: 'Ana', sofia: 'Sofia', marta: 'Marta' }
    const g = grouperAFaire(menages, (id) => noms[id])
    expect(g.map((x) => x.personneId)).toEqual(['ana', 'sofia'])
  })

  it('chambres déplaçables par priorité, « client présent » à part et à la fin', () => {
    const [ana] = grouperAFaire(menages, (id) => id)
    expect(ids(ana.mobiles)).toEqual(['a2', 'a3'])
    expect(ids(ana.clients)).toEqual(['a1'])
  })

  it('les chambres faites ne sont pas dans la liste à faire', () => {
    const [ana] = grouperAFaire(menages, (id) => id)
    expect(ids([...ana.mobiles, ...ana.clients])).not.toContain('a0')
  })
})

describe('rangFleche', () => {
  const mobiles = [ligne('a'), ligne('b'), ligne('c')]
  it('monter : rang actuel − 1 (rang compté à partir de 1)', () => {
    expect(rangFleche(mobiles, 'b', 'monter')).toBe(1)
    expect(rangFleche(mobiles, 'c', 'monter')).toBe(2)
  })
  it('descendre : rang actuel + 1', () => {
    expect(rangFleche(mobiles, 'a', 'descendre')).toBe(2)
  })
  it('null en tête pour monter, en dernière place pour descendre, ou ligne inconnue', () => {
    expect(rangFleche(mobiles, 'a', 'monter')).toBeNull()
    expect(rangFleche(mobiles, 'c', 'descendre')).toBeNull()
    expect(rangFleche(mobiles, 'zz', 'monter')).toBeNull()
  })
})

describe('indexDepot et rangDepot', () => {
  it('indexDepot : nombre de milieux au-dessus du pointeur', () => {
    expect(indexDepot([100, 200, 300], 50)).toBe(0)
    expect(indexDepot([100, 200, 300], 150)).toBe(1)
    expect(indexDepot([100, 200, 300], 999)).toBe(3)
  })

  const mobiles = [ligne('a'), ligne('b'), ligne('c'), ligne('d')]
  it('rang = index + 1 parmi les autres chambres déplaçables', () => {
    expect(rangDepot(mobiles, 'd', 0)).toBe(1)
    expect(rangDepot(mobiles, 'a', 2)).toBe(3)
  })
  it('borné : jamais au-delà de la dernière chambre déplaçable (les « client présent » restent derrière)', () => {
    expect(rangDepot(mobiles, 'a', 99)).toBe(4)
    expect(rangDepot(mobiles, 'd', -5)).toBe(1)
  })
  it('null si la chambre reste à sa place ou est inconnue', () => {
    expect(rangDepot(mobiles, 'b', 1)).toBeNull()
    expect(rangDepot(mobiles, 'd', 3)).toBeNull()
    expect(rangDepot(mobiles, 'zz', 0)).toBeNull()
  })
})

describe('deplacerDansListe (ordre optimiste)', () => {
  it('place l’id au rang donné', () => {
    expect(deplacerDansListe(['a', 'b', 'c', 'd'], 'c', 1)).toEqual(['c', 'a', 'b', 'd'])
    expect(deplacerDansListe(['a', 'b', 'c', 'd'], 'a', 3)).toEqual(['b', 'c', 'a', 'd'])
  })
  it('borne le rang entre 1 et n, ne change pas la liste reçue', () => {
    const avant = ['a', 'b', 'c']
    expect(deplacerDansListe(avant, 'a', 99)).toEqual(['b', 'c', 'a'])
    expect(deplacerDansListe(avant, 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(avant).toEqual(['a', 'b', 'c'])
  })
  it('id inconnu : liste inchangée', () => {
    expect(deplacerDansListe(['a', 'b'], 'z', 1)).toEqual(['a', 'b'])
  })
})

describe('appliquerOrdre', () => {
  const mobiles = [ligne('a'), ligne('b'), ligne('c')]
  it('sans ordre en attente : liste lue telle quelle', () => {
    expect(ids(appliquerOrdre(mobiles, undefined))).toEqual(['a', 'b', 'c'])
  })
  it('range selon l’ordre en attente', () => {
    expect(ids(appliquerOrdre(mobiles, ['c', 'a', 'b']))).toEqual(['c', 'a', 'b'])
  })
  it('ignore les ids disparus ; une chambre absente de l’ordre en attente va à la fin', () => {
    expect(ids(appliquerOrdre(mobiles, ['zz', 'b', 'a']))).toEqual(['b', 'a', 'c'])
  })
})

describe('avancement', () => {
  const menages = [
    ligne('a1'),
    ligne('a2', { statut: 'termine' }),
    ligne('a3', { statut: 'controle' }),
    ligne('s1', { personne_id: 'sofia', statut: 'termine' }),
    ligne('s2', { personne_id: 'sofia', statut: 'controle' }),
  ]

  it('global : faites = terminées + contrôlées', () => {
    expect(avancementGlobal(menages)).toEqual({ total: 5, faites: 4, terminees: 2, controlees: 2, afaire: 1 })
  })

  it('global vide', () => {
    expect(avancementGlobal([])).toEqual({ total: 0, faites: 0, terminees: 0, controlees: 0, afaire: 0 })
  })

  it('par personne, dans l’ordre des noms, avec « a terminé »', () => {
    const noms: Record<string, string> = { ana: 'Ana', sofia: 'Aline' }
    const r = avancementParPersonne(menages, (id) => noms[id])
    expect(r.map((x) => x.personneId)).toEqual(['sofia', 'ana'])
    expect(r[0]).toMatchObject({ total: 2, faites: 2, controlees: 1, terminees: 1, aTermine: true })
    expect(r[1]).toMatchObject({ total: 3, faites: 2, aTermine: false })
  })
})

// ───────── Fix round 1 : focus après un déplacement, tri par heure ─────────
import { comparerHeures, decisionFocus, finirMarque, type MarqueFocus } from '@/ecrans/direction/regles'

describe('focus après un déplacement', () => {
  const poser = (id: string, jeton: number): MarqueFocus => ({ id, jeton, enCours: true })

  it('déplacement accepté : focus perdu → rendu UNE fois ; ensuite plus rien', () => {
    let marque: MarqueFocus | null = poser('poignee-104', 1)
    // Rendu optimiste : React a déplacé la ligne, le focus est tombé sur <body>.
    expect(decisionFocus(marque, null)).toBe('rendre')
    // Focus rendu, action toujours en cours : on garde la marque (la relecture peut encore déplacer la ligne).
    expect(decisionFocus(marque, 'poignee-104')).toBe('rien')
    // Fin de l'action.
    marque = finirMarque(marque, 1)
    expect(decisionFocus(marque, 'poignee-104')).toBe('effacer')
    marque = null
    // Un rendu plus tard, focus sur <body> (clic dans le vide) : rien n'est volé.
    expect(decisionFocus(marque, null)).toBe('rien')
  })

  it('fin de l’action avec le focus perdu : rendre puis effacer', () => {
    expect(decisionFocus(finirMarque(poser('monter-104', 1), 1), null)).toBe('rendre-et-effacer')
  })

  it('second appui ignoré par le verrou : la marque du premier n’est pas touchée', () => {
    const marque = poser('poignee-104', 1)
    // Appui ignoré : son appel n'a jamais été lancé, donc aucun jeton (0) ; il ne finit pas la marque du premier.
    expect(finirMarque(marque, 0)).toBe(marque)
    expect(finirMarque(marque, 2)).toBe(marque)
    expect(decisionFocus(marque, null)).toBe('rendre')
  })

  it('l’utilisateur a mis le focus ailleurs : on efface sans rien voler', () => {
    expect(decisionFocus(poser('poignee-104', 1), 'monter-110')).toBe('effacer')
    expect(decisionFocus(poser('poignee-104', 1), '')).toBe('effacer') // élément sans id
  })

  it('pas de marque : rien', () => {
    expect(decisionFocus(null, null)).toBe('rien')
    expect(finirMarque(null, 1)).toBeNull()
  })
})

describe('comparerHeures', () => {
  it('ordre croissant, sans heure à la fin, jamais NaN', () => {
    const l = [
      { id: 'b', h: '2026-12-02T10:00:00+00:00' },
      { id: 'n', h: null },
      { id: 'a', h: '2026-12-02T09:00:00Z' },
      { id: 'x', h: 'pas une date' },
    ]
    expect([...l].sort((p, q) => comparerHeures(p.h, q.h)).map((x) => x.id)).toEqual(['a', 'b', 'n', 'x'])
    const r = comparerHeures(null, null)
    expect(Number.isNaN(r)).toBe(false)
  })
  it('décroissant : sans heure toujours à la fin', () => {
    const l = [{ h: null }, { h: '2026-12-02T09:00:00Z' }, { h: '2026-12-02T10:00:00Z' }]
    expect([...l].sort((p, q) => comparerHeures(p.h, q.h, 'decroissant')).map((x) => x.h)).toEqual([
      '2026-12-02T10:00:00Z',
      '2026-12-02T09:00:00Z',
      null,
    ])
  })
})
