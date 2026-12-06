import { describe, expect, it } from 'vitest'
import { ordonner, type MenageEcran } from '@/lib/ordre'

// Fabrique une ligne d'essai : seuls les champs utiles à l'ordre changent d'un essai à l'autre.
function ligne(id: string, champs: Partial<MenageEcran> = {}): MenageEcran {
  return {
    id,
    jour: '2026-12-02',
    chambre_id: `ch-${id}`,
    numero: id,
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

const ids = (liste: MenageEcran[]) => liste.map((m) => m.id)

describe('ordonner', () => {
  it('chambres à faire par priorité croissante', () => {
    const r = ordonner([ligne('c', { priorite: 3 }), ligne('a', { priorite: 1 }), ligne('b', { priorite: 2 })])
    expect(ids(r)).toEqual(['a', 'b', 'c'])
  })

  it('une reprise n’est pas forcée en tête : seule sa priorité compte', () => {
    const r = ordonner([
      ligne('a', { priorite: 1 }),
      ligne('b', { priorite: 2, reprise_motif: 'Vitres', reprise_a: '2026-12-02T10:00:00Z' }),
    ])
    expect(ids(r)).toEqual(['a', 'b'])
    // renvoyer donne à la reprise la plus petite priorité − 1 : elle passe alors devant.
    const r2 = ordonner([ligne('a', { priorite: 1 }), ligne('b', { priorite: 0, reprise_motif: 'Vitres' })])
    expect(ids(r2)).toEqual(['b', 'a'])
  })

  it('« client présent » en fin des chambres à faire, quelle que soit sa priorité', () => {
    const r = ordonner([
      ligne('a', { priorite: 1, client_present_a: '2026-12-02T09:00:00Z' }),
      ligne('b', { priorite: 2 }),
      ligne('c', { priorite: 3 }),
      ligne('f', { statut: 'termine', termine_a: '2026-12-02T08:00:00Z' }),
    ])
    expect(ids(r)).toEqual(['b', 'c', 'a', 'f'])
  })

  it('plusieurs « client présent » : entre eux, par priorité', () => {
    const r = ordonner([
      ligne('a', { priorite: 2, client_present_a: '2026-12-02T09:00:00Z' }),
      ligne('b', { priorite: 1, client_present_a: '2026-12-02T09:30:00Z' }),
      ligne('c', { priorite: 3 }),
    ])
    expect(ids(r)).toEqual(['c', 'b', 'a'])
  })

  it('chambres faites après, la plus récemment terminée d’abord (contrôlées comprises)', () => {
    const r = ordonner([
      ligne('t1', { statut: 'termine', termine_a: '2026-12-02T08:00:00Z' }),
      ligne('a', { priorite: 9 }),
      ligne('c1', { statut: 'controle', termine_a: '2026-12-02T09:00:00Z', note: 3 }),
      ligne('t2', { statut: 'termine', termine_a: '2026-12-02T08:30:00Z' }),
    ])
    expect(ids(r)).toEqual(['a', 'c1', 't2', 't1'])
  })

  it('« client présent » et reprise ne comptent pas pour une chambre faite', () => {
    const r = ordonner([
      ligne('f1', { statut: 'termine', termine_a: '2026-12-02T08:00:00Z', client_present_a: '2026-12-02T07:00:00Z' }),
      ligne('f2', { statut: 'termine', termine_a: '2026-12-02T09:00:00Z', reprise_motif: 'Vitres' }),
    ])
    expect(ids(r)).toEqual(['f2', 'f1'])
  })

  it('à priorité égale, départage par id comme la vue : même résultat quel que soit l’ordre d’entrée', () => {
    const lignes = [ligne('b', { priorite: 1 }), ligne('a', { priorite: 1 }), ligne('c', { priorite: 1 })]
    expect(ids(ordonner(lignes))).toEqual(['a', 'b', 'c'])
    expect(ids(ordonner([...lignes].reverse()))).toEqual(['a', 'b', 'c'])
  })

  it('heures de fin dans des formats différents (optimiste Z / base +00:00 en microsecondes) : comparées en temps', () => {
    const r = ordonner([
      ligne('opti', { statut: 'termine', termine_a: '2026-12-02T12:44:51.000+01:00' }), // = 11:44:51 UTC
      ligne('base', { statut: 'termine', termine_a: '2026-12-02T11:44:52.304123+00:00' }),
    ])
    expect(ids(r)).toEqual(['base', 'opti'])
  })

  it('ne modifie pas la liste reçue', () => {
    const lignes = [ligne('b', { priorite: 2 }), ligne('a', { priorite: 1 })]
    ordonner(lignes)
    expect(ids(lignes)).toEqual(['b', 'a'])
  })
})
