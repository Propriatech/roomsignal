// Petites fonctions de la cloche, sans React ni réseau : testées seules (tests/unite/cloche.test.ts).
import { decaler, heure, jourDans } from './jour'

/** Texte de la pastille rouge : rien à 0, le nombre de 1 à 9, « 9+ » au-delà. */
export function texteBadge(nonLues: number): string | null {
  if (nonLues <= 0) return null
  return nonLues > 9 ? '9+' : String(nonLues)
}

/**
 * Nom du bouton lu par un lecteur d'écran. La pastille seule ne suffit pas (elle n'est qu'une couleur et
 * s'arrête à « 9+ ») : le nom donne le nombre exact. `chargement` vrai : « Notifications » seul.
 */
export function nomAccessible(nonLues: number, chargement = false): string {
  // Avant la première lecture, on ne sait pas encore : on n'annonce ni « aucune » ni un nombre.
  if (chargement) return 'Notifications'
  if (nonLues <= 0) return 'Notifications, aucune nouvelle'
  return `Notifications, ${nonLues} ${nonLues === 1 ? 'non lue' : 'non lues'}`
}

/**
 * Heure d'une notification, dans le fuseau de l'hôtel : « 10 h 05 » aujourd'hui, « hier 18 h 05 » la veille,
 * « 29/11 18 h 05 » avant. `maintenant` vient de l'horloge de l'appareil : il ne sert qu'à ce libellé.
 */
export function libelleHeure(iso: string, fuseau: string, maintenant: Date = new Date()): string {
  const jour = jourDans(fuseau, new Date(iso))
  const aujourdhui = jourDans(fuseau, maintenant)
  const h = heure(iso, fuseau)
  if (jour === aujourdhui) return h
  if (jour === decaler(aujourdhui, -1)) return `hier ${h}`
  const [, mois, j] = jour.split('-')
  return `${j}/${mois} ${h}`
}

/**
 * Les notifications à annoncer par un petit message : celles qui apparaissent dans une nouvelle lecture
 * et n'étaient pas dans la précédente, encore non lues. `precedents` null = première lecture : rien
 * (ce qui était déjà là à l'ouverture de l'écran ne s'annonce pas). Garde l'ordre de `liste`.
 */
export function aAnnoncer<T extends { id: string; lue: boolean }>(precedents: ReadonlySet<string> | null, liste: T[]): T[] {
  if (!precedents) return []
  return liste.filter((x) => !x.lue && !precedents.has(x.id))
}

/**
 * Texte du petit message pour des notifications arrivées ensemble (la plus récente d'abord) :
 * le texte de la plus récente, suivi de « (+1 autre) » ou « (+N autres) » s'il y en a plusieurs. null si aucune.
 */
export function texteAnnonce(nouvelles: { texte: string }[]): string | null {
  if (nouvelles.length === 0) return null
  const autres = nouvelles.length - 1
  if (autres === 0) return nouvelles[0].texte
  return `${nouvelles[0].texte} (+${autres} ${autres === 1 ? 'autre' : 'autres'})`
}
