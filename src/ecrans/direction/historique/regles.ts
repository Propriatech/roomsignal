// Textes de l'onglet « Historique » (date, résumé d'un jour, note). Sans React ni réseau : tests/unite/historique.test.ts.
import type { JourHistorique } from '@/lib/historique'
import { heure } from '@/lib/jour'
import { pluriel } from '@/lib/texte'

/** Nombre de jours lus d'abord, puis au plus (« Afficher plus de jours »). */
export const JOURS_DEBUT = 30
export const JOURS_MAX = 90

/** Note moyenne avec la virgule française et une décimale (« 2,3 »), « — » sans note. */
export const formaterNote = (note: number | null) => (note === null ? '—' : note.toFixed(1).replace('.', ','))

/** Les morceaux de la ligne d'un jour ; null = rien à afficher pour ce morceau. */
export interface ResumeJour {
  menages: string
  fin: string | null
  note: string | null
  reprises: string | null
  signalements: string
  nonFaites: string | null
}

export function resumeJour(j: JourHistorique, fuseau: string): ResumeJour {
  return {
    menages: `${pluriel(j.departs, 'départ', 'départs')} · ${pluriel(j.recouches, 'recouche', 'recouches')}`,
    fin: j.fin ? `Fini à ${heure(j.fin, fuseau)}` : null,
    note: j.note_moyenne === null ? null : `${formaterNote(j.note_moyenne)} / 3`,
    reprises: j.reprises > 0 ? pluriel(j.reprises, 'reprise', 'reprises') : null,
    signalements: pluriel(j.signalements.length, 'signalement', 'signalements'),
    nonFaites: j.non_faites > 0 ? pluriel(j.non_faites, 'chambre non faite', 'chambres non faites') : null,
  }
}

/** Titre de la liste : « Le dernier jour », « 7 derniers jours ». */
export const titreListe = (n: number) => (n === 1 ? 'Le dernier jour' : `${n} derniers jours`)

/** « Afficher plus de jours » : seulement quand on a demandé 30 jours et qu'ils sont tous là (il y en a peut-être d'autres). */
export const peutAfficherPlus = (recus: number, demandes: number) => demandes === JOURS_DEBUT && recus >= JOURS_DEBUT
