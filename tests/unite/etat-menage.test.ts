// Ligne d'état d'une chambre (employé, Suivi de la direction) : une seule précédence, celle d'etatMenage.
import { describe, expect, test } from 'vitest'
import { statutDe } from '@/lib/etat-menage'
import type { MenageEcran } from '@/lib/ordre'

const FUSEAU = 'Europe/Zurich'
const m = (champs: Partial<MenageEcran> = {}): MenageEcran => ({
  id: 'm-1', jour: '2026-12-02', chambre_id: 'c-1', numero: '101', etage: 1, type_chambre: null, personne_id: 'p-1',
  type: 'depart', statut: 'afaire', priorite: 1, termine_a: null, controle_a: null, note: null, commentaire: null,
  reprise_motif: null, reprise_a: null, client_present_a: null, ...champs,
})

describe('statutDe', () => {
  test('à faire', () => expect(statutDe(m(), FUSEAU)).toEqual({ etat: 'afaire' }))
  test('client présent passe avant la reprise (chambre à faire)', () => {
    expect(statutDe(m({ client_present_a: '2026-12-02T09:12:00Z', reprise_motif: 'Vitres' }), FUSEAU)).toEqual({ etat: 'client', heure: '10 h 12' })
  })
  test('reprise', () => expect(statutDe(m({ reprise_motif: 'Vitres' }), FUSEAU)).toEqual({ etat: 'reprise' }))
  test('terminée : heure ; client présent et reprise ne comptent plus', () => {
    expect(statutDe(m({ statut: 'termine', termine_a: '2026-12-02T09:12:00Z', client_present_a: '2026-12-02T08:00:00Z', reprise_motif: 'x' }), FUSEAU)).toEqual({ etat: 'termine', heure: '10 h 12' })
    expect(statutDe(m({ statut: 'termine' }), FUSEAU)).toEqual({ etat: 'termine', heure: '' })
  })
  test('contrôlée : note, ou sans note', () => {
    expect(statutDe(m({ statut: 'controle', note: 3 }), FUSEAU)).toEqual({ etat: 'controle', note: 3 })
    expect(statutDe(m({ statut: 'controle' }), FUSEAU)).toEqual({ etat: 'controle', note: null })
  })
})
