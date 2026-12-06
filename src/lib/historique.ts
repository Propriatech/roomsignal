// Forme d'un jour renvoyé par la fonction SQL historique() (migration 0014), et son contrôle.
// Fichier sans React ni réseau : testé seul (tests/unite/historique.test.ts).
//
// Pourquoi un contrôle : le type généré pour historique() est `Json` (n'importe quoi). Si la réponse n'a pas la
// forme attendue (fonction modifiée, version différente), l'écran affiche « Impossible de charger » au lieu de planter.

/** Une personne ce jour-là. */
export interface PersonneHistorique {
  prenom: string
  /** Chambres qu'elle avait ce jour-là. */
  chambres: number
  /** Dont terminées ou contrôlées. */
  faites: number
  /** Heure (ISO) de sa dernière chambre terminée, null si aucune. */
  fin: string | null
  /** Moyenne de ses notes, une décimale, null sans note. */
  note_moyenne: number | null
}

/** Un signalement de ce jour-là. */
export interface SignalementHistorique {
  /** Numéro de la chambre (même retirée depuis). */
  numero: string
  motifs: string[]
  detail: string | null
  /** Chemin de la photo dans le stockage, null sans photo. */
  photo_chemin: string | null
  /** Prénom de l'auteur (même désactivé depuis) ; null seulement si la personne n'existe plus du tout. */
  prenom: string | null
  cree_a: string
}

/** Un jour passé. */
export interface JourHistorique {
  /** AAAA-MM-JJ */
  jour: string
  departs: number
  recouches: number
  /** Nombre de chambres prévues ce jour-là (départs + recouches). */
  total: number
  /** Terminées ou contrôlées. */
  faites: number
  controlees: number
  /** Restées « à faire » à minuit. */
  non_faites: number
  /** Heure (ISO) de la dernière chambre terminée, null si aucune. */
  fin: string | null
  note_moyenne: number | null
  /** Chambres renvoyées par la contrôleuse ce jour-là (refaites ou non). */
  reprises: number
  /** Triées par prénom. */
  personnes: PersonneHistorique[]
  /** Du plus ancien au plus récent. */
  signalements: SignalementHistorique[]
}

type Objet = Record<string, unknown>

const estObjet = (v: unknown): v is Objet => typeof v === 'object' && v !== null && !Array.isArray(v)
const estNombre = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
const texteOuNull = (v: unknown) => v === null || typeof v === 'string'
const nombreOuNull = (v: unknown) => v === null || estNombre(v)

function estPersonne(v: unknown): boolean {
  return estObjet(v) && typeof v.prenom === 'string' && estNombre(v.chambres) && estNombre(v.faites) && texteOuNull(v.fin) && nombreOuNull(v.note_moyenne)
}

function estSignalement(v: unknown): boolean {
  return (
    estObjet(v) &&
    typeof v.numero === 'string' &&
    Array.isArray(v.motifs) &&
    v.motifs.every((m) => typeof m === 'string') &&
    texteOuNull(v.detail) &&
    texteOuNull(v.photo_chemin) &&
    texteOuNull(v.prenom) &&
    typeof v.cree_a === 'string'
  )
}

function estJour(v: unknown): boolean {
  if (!estObjet(v) || typeof v.jour !== 'string') return false
  const nombres = ['departs', 'recouches', 'total', 'faites', 'controlees', 'non_faites', 'reprises']
  return (
    nombres.every((n) => estNombre(v[n])) &&
    texteOuNull(v.fin) &&
    nombreOuNull(v.note_moyenne) &&
    Array.isArray(v.personnes) &&
    v.personnes.every(estPersonne) &&
    Array.isArray(v.signalements) &&
    v.signalements.every(estSignalement)
  )
}

/** Vrai si la réponse a bien la forme d'une liste de jours. */
export function estHistorique(v: unknown): v is JourHistorique[] {
  return Array.isArray(v) && v.every(estJour)
}
