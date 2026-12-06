import { describe, expect, it } from 'vitest'
import type { MenageEcran } from '@/lib/ordre'
import {
  aControlerEnPremier,
  compterCases,
  composerCommentaire,
  decomposerCommentaire,
  libelleCle,
  saisiePerimee,
  texteAControler,
} from '@/ecrans/controle/regles'
import { comparerNumeros, grouperParEtage } from '@/lib/etages'
import { etatMenage as etatCle } from '@/lib/etat-menage'

const FUSEAU = 'Europe/Zurich'

function ligne(numero: string, champs: Partial<MenageEcran> = {}): MenageEcran {
  return {
    id: `m-${numero}`,
    jour: '2026-12-02',
    chambre_id: `ch-${numero}`,
    numero,
    etage: 1,
    type_chambre: 'Double',
    personne_id: 'p-ana',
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

describe('comparerNumeros (ordre naturel)', () => {
  it('9 < 10 < 101 < A1', () => {
    expect(['A1', '101', '10', '9'].sort(comparerNumeros)).toEqual(['9', '10', '101', 'A1'])
  })
  it('102 avant 1010, 2 avant 12', () => {
    expect(['1010', '12', '102', '2'].sort(comparerNumeros)).toEqual(['2', '12', '102', '1010'])
  })
})

describe('grouperParEtage', () => {
  const c = (numero: string, etage: number | null) => ({ numero, etage })

  it('un groupe par étage, du plus bas au plus haut, numéros dans l’ordre naturel', () => {
    const g = grouperParEtage([c('201', 2), c('12', 1), c('9', 1), c('001', 0)])
    expect(g.map((x) => x.titre)).toEqual(['Rez-de-chaussée', '1er étage', '2e étage'])
    expect(g[1].cases.map((x) => x.numero)).toEqual(['9', '12'])
  })

  it('les chambres sans étage forment un dernier groupe « Autres »', () => {
    const g = grouperParEtage([c('A2', null), c('101', 1), c('A1', null)])
    expect(g.map((x) => x.titre)).toEqual(['1er étage', 'Autres'])
    expect(g[1].cases.map((x) => x.numero)).toEqual(['A1', 'A2'])
  })

  it('un seul groupe : pas de titre (hôtel sans étages)', () => {
    expect(grouperParEtage([c('2', null), c('1', null)])).toEqual([{ etage: null, titre: null, cases: [c('1', null), c('2', null)] }])
    expect(grouperParEtage([c('3', 1), c('1', 1)])[0].titre).toBeNull()
  })

  it('liste vide : aucun groupe', () => {
    expect(grouperParEtage([])).toEqual([])
  })
})

describe('etatCle', () => {
  it('pas de ligne du jour → libre', () => {
    expect(etatCle(null)).toBe('libre')
  })
  it('à faire, client présent, à reprendre', () => {
    expect(etatCle(ligne('1'))).toBe('afaire')
    expect(etatCle(ligne('1', { client_present_a: '2026-12-02T09:00:00Z' }))).toBe('client')
    expect(etatCle(ligne('1', { reprise_motif: 'Vitres', reprise_a: '2026-12-02T09:00:00Z' }))).toBe('reprise')
  })
  it('client présent et reprise ne comptent plus une fois la chambre terminée', () => {
    const champs = { client_present_a: '2026-12-02T09:00:00Z', reprise_motif: 'Vitres', termine_a: '2026-12-02T10:00:00Z' }
    expect(etatCle(ligne('1', { ...champs, statut: 'termine' }))).toBe('termine')
    expect(etatCle(ligne('1', { ...champs, statut: 'controle', note: 3 }))).toBe('controle')
  })
})

describe('libelleCle (nom accessible)', () => {
  it('terminée : heure de fin et « à contrôler »', () => {
    // 09:12 UTC = 10 h 12 à Zurich (hiver)
    const m = ligne('104', { statut: 'termine', termine_a: '2026-12-02T09:12:00Z' })
    expect(libelleCle('104', m, 0, FUSEAU)).toBe('Chambre 104, terminée à 10 h 12, à contrôler')
  })
  it('contrôlée avec la note, départ et signalements', () => {
    const m = ligne('104', { statut: 'controle', note: 2, type: 'depart', termine_a: '2026-12-02T09:00:00Z', controle_a: '2026-12-02T09:30:00Z' })
    expect(libelleCle('104', m, 2, FUSEAU)).toBe('Chambre 104, contrôlée à 10 h 30, 2 étoiles, départ, 2 signalements')
  })
  it('libre, à faire, client présent, à reprendre', () => {
    expect(libelleCle('103', null, 0, FUSEAU)).toBe('Chambre 103, pas de ménage aujourd’hui')
    expect(libelleCle('1', ligne('1'), 1, FUSEAU)).toBe('Chambre 1, à faire, 1 signalement')
    expect(libelleCle('1', ligne('1', { client_present_a: '2026-12-02T09:00:00Z' }), 0, FUSEAU)).toBe('Chambre 1, client présent')
    expect(libelleCle('1', ligne('1', { reprise_motif: 'Vitres' }), 0, FUSEAU)).toBe('Chambre 1, à reprendre')
  })
})

describe('en-tête et compteurs', () => {
  it('texte du nombre de chambres à contrôler', () => {
    expect(texteAControler(0)).toBe('Rien à contrôler pour le moment.')
    expect(texteAControler(1)).toBe('1 chambre à contrôler')
    expect(texteAControler(5)).toBe('5 chambres à contrôler')
  })
  it('compte à faire (reprises et clients compris), à contrôler, contrôlées ; les libres ne comptent pas', () => {
    const c = compterCases([
      null,
      ligne('1'),
      ligne('2', { reprise_motif: 'Vitres' }),
      ligne('3', { client_present_a: '2026-12-02T09:00:00Z' }),
      ligne('4', { statut: 'termine' }),
      ligne('5', { statut: 'controle' }),
      ligne('6', { statut: 'controle' }),
    ])
    expect(c).toEqual({ afaire: 3, termine: 1, controle: 2 })
  })
})

describe('aControlerEnPremier', () => {
  it('seulement les terminées : départs d’abord, puis la plus anciennement terminée', () => {
    const r = aControlerEnPremier([
      ligne('1', { statut: 'termine', termine_a: '2026-12-02T08:00:00Z' }),
      ligne('2', { statut: 'termine', type: 'depart', termine_a: '2026-12-02T09:00:00Z' }),
      ligne('3', { statut: 'termine', type: 'depart', termine_a: '2026-12-02T08:30:00Z' }),
      ligne('4', { statut: 'controle', termine_a: '2026-12-02T07:00:00Z' }),
      ligne('5'),
    ])
    expect(r.map((m) => m.numero)).toEqual(['3', '2', '1'])
  })
})

describe('commentaire du contrôle', () => {
  const rapides = ['Rien à signaler', 'Poussière', 'Salle de bain', 'Vitres']

  it('compose : commentaires rapides puis texte libre', () => {
    expect(composerCommentaire(['Poussière', 'Vitres'], '  coin fenêtre ')).toBe('Poussière, Vitres. coin fenêtre')
    expect(composerCommentaire(['Vitres'], '')).toBe('Vitres')
    expect(composerCommentaire([], 'seul')).toBe('seul')
    expect(composerCommentaire([], '  ')).toBe('')
  })
  it('décompose un commentaire enregistré pour « Modifier »', () => {
    expect(decomposerCommentaire('Poussière, Vitres. coin fenêtre. Et le reste', rapides)).toEqual({
      rapides: ['Poussière', 'Vitres'],
      texte: 'coin fenêtre. Et le reste',
    })
    expect(decomposerCommentaire('Vitres', rapides)).toEqual({ rapides: ['Vitres'], texte: '' })
    expect(decomposerCommentaire('Rien de spécial. Merci', rapides)).toEqual({ rapides: [], texte: 'Rien de spécial. Merci' })
    expect(decomposerCommentaire(null, rapides)).toEqual({ rapides: [], texte: '' })
  })
})

describe('saisiePerimee (la chambre a changé pendant que la fiche était ouverte)', () => {
  const REVENUE = 'Cette chambre n’est plus à contrôler : elle est revenue à faire.'
  const CONTROLEE = 'Cette chambre vient d’être contrôlée.'
  const SORTIE = 'Cette chambre n’est plus dans la liste du jour.'

  // Chaque couple (base de la saisie, statut actuel), sans action de notre part en vol.
  it.each([
    ['termine', 'termine', null],
    ['termine', 'afaire', REVENUE],
    ['termine', 'controle', CONTROLEE],
    ['termine', null, SORTIE],
    ['controle', 'controle', null],
    ['controle', 'afaire', REVENUE],
    // Renvoyée puis terminée de nouveau : la noter reste possible (le serveur accepte), la saisie vaut.
    ['controle', 'termine', null],
    ['controle', null, SORTIE],
  ] as const)('base %s, statut %s → %s', (base, actuel, attendu) => {
    expect(saisiePerimee(base, actuel)).toBe(attendu)
  })

  it('pendant notre propre envoi, le statut attendu (optimiste) n’est pas un changement', () => {
    expect(saisiePerimee('termine', 'controle', 'controle')).toBeNull() // « Valider » en vol
    expect(saisiePerimee('termine', 'afaire', 'afaire')).toBeNull() // « Renvoyer » en vol
  })

  it('pendant notre envoi, un AUTRE changement reste visible', () => {
    expect(saisiePerimee('termine', 'afaire', 'controle')).toBe(REVENUE)
    expect(saisiePerimee('termine', null, 'controle')).toBe(SORTIE)
    expect(saisiePerimee('termine', 'controle', 'afaire')).toBe(CONTROLEE)
  })
})
