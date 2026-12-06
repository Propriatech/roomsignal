// Onglet « Historique » : contrôle de la réponse du serveur et textes d'une ligne de jour (sans réseau).
import { describe, expect, test } from 'vitest'
import { estHistorique, type JourHistorique } from '@/lib/historique'
import { formaterNote, peutAfficherPlus, resumeJour, titreListe } from '@/ecrans/direction/historique/regles'
import { dateLongue as dateHistorique } from '@/lib/jour'
import { pluriel } from '@/lib/texte'

const jour = (champs: Partial<JourHistorique> = {}): JourHistorique => ({
  jour: '2026-12-01',
  departs: 2,
  recouches: 3,
  total: 5,
  faites: 4,
  controlees: 3,
  non_faites: 1,
  fin: '2026-12-01T13:32:00+00:00',
  note_moyenne: 2.3,
  reprises: 1,
  personnes: [{ prenom: 'Ana', chambres: 3, faites: 2, fin: '2026-12-01T09:20:00+00:00', note_moyenne: 3 }],
  signalements: [
    { numero: '101', motifs: ['Ampoule'], detail: null, photo_chemin: 'x/y/z.jpg', prenom: 'Ana', cree_a: '2026-12-01T08:00:00+00:00' },
  ],
  ...champs,
})

describe('estHistorique', () => {
  test('accepte une liste vide et une liste bien formée', () => {
    expect(estHistorique([])).toBe(true)
    expect(estHistorique([jour()])).toBe(true)
    expect(estHistorique([jour({ fin: null, note_moyenne: null, personnes: [], signalements: [] })])).toBe(true)
    // Auteur d'un signalement introuvable : prénom null accepté.
    const s = { ...jour().signalements[0], prenom: null }
    expect(estHistorique([jour({ signalements: [s] })])).toBe(true)
  })

  test('refuse ce qui n’est pas la forme attendue', () => {
    expect(estHistorique(null)).toBe(false)
    expect(estHistorique({})).toBe(false)
    expect(estHistorique([null])).toBe(false)
    expect(estHistorique([{ ...jour(), total: '5' }])).toBe(false)
    expect(estHistorique([{ ...jour(), jour: 20261201 }])).toBe(false)
    expect(estHistorique([{ ...jour(), personnes: null }])).toBe(false)
    expect(estHistorique([jour({ personnes: [{ prenom: 'Ana' } as never] })])).toBe(false)
    expect(estHistorique([jour({ signalements: [{ ...jour().signalements[0], motifs: 'Ampoule' } as never] })])).toBe(false)
    const { reprises: _, ...sansReprises } = jour()
    expect(estHistorique([sansReprises])).toBe(false)
  })
})

describe('pluriel', () => {
  test('singulier pour 0 et 1, pluriel au-delà', () => {
    expect(pluriel(0, 'signalement', 'signalements')).toBe('0 signalement')
    expect(pluriel(1, 'départ', 'départs')).toBe('1 départ')
    expect(pluriel(2, 'départ', 'départs')).toBe('2 départs')
  })
})

describe('formaterNote', () => {
  test('virgule française, une décimale ; « — » sans note', () => {
    expect(formaterNote(2.3)).toBe('2,3')
    expect(formaterNote(3)).toBe('3,0')
    expect(formaterNote(null)).toBe('—')
  })
})

describe('dateHistorique', () => {
  test('date longue en français, « 1er » le premier du mois', () => {
    expect(dateHistorique('2026-12-01')).toBe('Mardi 1er décembre')
    expect(dateHistorique('2026-12-02')).toBe('Mercredi 2 décembre')
    expect(dateHistorique('2026-11-30')).toBe('Lundi 30 novembre')
  })
})

describe('resumeJour', () => {
  test('tous les morceaux, fin à l’heure de l’hôtel', () => {
    expect(resumeJour(jour(), 'Europe/Zurich')).toEqual({
      menages: '2 départs · 3 recouches',
      fin: 'Fini à 14 h 32',
      note: '2,3 / 3',
      reprises: '1 reprise',
      signalements: '1 signalement',
      nonFaites: '1 chambre non faite',
    })
  })

  test('singuliers, et morceaux absents quand il n’y a rien à dire', () => {
    const r = resumeJour(
      jour({ departs: 1, recouches: 1, fin: null, note_moyenne: null, reprises: 0, non_faites: 0, signalements: [] }),
      'Europe/Zurich',
    )
    expect(r).toEqual({ menages: '1 départ · 1 recouche', fin: null, note: null, reprises: null, signalements: '0 signalement', nonFaites: null })
  })

  test('pluriels', () => {
    const s = jour().signalements[0]
    const r = resumeJour(jour({ reprises: 2, non_faites: 2, signalements: [s, s] }), 'Europe/Zurich')
    expect(r).toMatchObject({ reprises: '2 reprises', signalements: '2 signalements', nonFaites: '2 chambres non faites' })
  })
})

describe('titreListe et peutAfficherPlus', () => {
  test('titre selon le nombre de jours', () => {
    expect(titreListe(1)).toBe('Le dernier jour')
    expect(titreListe(7)).toBe('7 derniers jours')
  })

  test('« Afficher plus » seulement quand 30 jours sont demandés et la liste est pleine', () => {
    expect(peutAfficherPlus(30, 30)).toBe(true)
    expect(peutAfficherPlus(29, 30)).toBe(false)
    expect(peutAfficherPlus(90, 90)).toBe(false)
  })
})
