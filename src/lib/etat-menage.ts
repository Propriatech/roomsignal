// L'état d'un ménage tel que les écrans le montrent (clé de la contrôleuse, ligne de l'employé, Suivi, Préparer).
// Un seul endroit décide de la précédence. Sans React ni réseau : tests/unite/controle.test.ts.
import type { PropsStatut } from '@/composants/Statut'
import { heure } from './jour'
import { aReprendre, clientPresent, type MenageEcran } from './ordre'

/** 'libre' : pas de ménage aujourd'hui (aucune ligne du jour). */
export type EtatMenage = 'libre' | 'afaire' | 'client' | 'reprise' | 'termine' | 'controle'

/**
 * Terminée et contrôlée d'abord ; pour une chambre à faire, « client présent » passe avant « à reprendre ».
 * Client présent et reprise ne comptent que pour une chambre à faire (les champs restent après « Terminé »).
 */
export function etatMenage(m: MenageEcran | null): EtatMenage {
  if (!m) return 'libre'
  if (m.statut === 'termine') return 'termine'
  if (m.statut === 'controle') return 'controle'
  if (clientPresent(m)) return 'client'
  if (aReprendre(m)) return 'reprise'
  return 'afaire'
}

/** Ce que dit la ligne d'état (composant Statut) d'une chambre de la journée, d'après etatMenage. */
export function statutDe(m: MenageEcran, fuseau: string): PropsStatut {
  switch (etatMenage(m)) {
    case 'controle':
      return { etat: 'controle', note: m.note } // note absente : « Contrôlée » sans étoiles
    case 'termine':
      return { etat: 'termine', heure: m.termine_a ? heure(m.termine_a, fuseau) : '' }
    case 'client':
      return { etat: 'client', heure: m.client_present_a ? heure(m.client_present_a, fuseau) : '' }
    case 'reprise':
      return { etat: 'reprise' }
    default:
      return { etat: 'afaire' }
  }
}
