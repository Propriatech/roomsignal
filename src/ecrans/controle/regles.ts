// Règles de l'écran de contrôle, sans React ni réseau : elles se testent seules (tests/unite/controle.test.ts).
// Les étages (src/lib/etages.ts) et l'état d'un ménage (src/lib/etat-menage.ts) sont communs à tous les écrans.
import { comparerNumeros } from '@/lib/etages'
import { etatMenage } from '@/lib/etat-menage'
import { heure } from '@/lib/jour'
import type { MenageEcran } from '@/lib/ordre'
import { pluriel } from '@/lib/texte'

// ───────── État d'une clé ─────────

/**
 * Nom accessible d'une clé : numéro, état (sans couleur), puis départ et signalements.
 * Ex. « Chambre 104, terminée à 10 h 12, à contrôler ».
 */
export function libelleCle(numero: string, m: MenageEcran | null, nbSignalements: number, fuseau: string): string {
  const parties = [`Chambre ${numero}`]
  const e = etatMenage(m)
  if (e === 'libre' || !m) return `${parties[0]}, pas de ménage aujourd’hui`
  if (e === 'termine') parties.push(m.termine_a ? `terminée à ${heure(m.termine_a, fuseau)}` : 'terminée', 'à contrôler')
  else if (e === 'controle') {
    parties.push(m.controle_a ? `contrôlée à ${heure(m.controle_a, fuseau)}` : 'contrôlée')
    if (m.note !== null) parties.push(pluriel(m.note, 'étoile', 'étoiles'))
  } else parties.push(e === 'client' ? 'client présent' : e === 'reprise' ? 'à reprendre' : 'à faire')
  if (m.type === 'depart') parties.push('départ')
  if (nbSignalements > 0) parties.push(pluriel(nbSignalements, 'signalement', 'signalements'))
  return parties.join(', ')
}

// ───────── En-tête et compteurs ─────────

/** Ligne d'en-tête : « 5 chambres à contrôler », « 1 chambre à contrôler », ou l'état calme. */
export function texteAControler(n: number): string {
  if (n === 0) return 'Rien à contrôler pour le moment.'
  return `${pluriel(n, 'chambre', 'chambres')} à contrôler`
}

export interface Compteurs {
  /** À faire, reprises et « client présent » compris. */
  afaire: number
  /** Terminées, en attente de contrôle. */
  termine: number
  controle: number
}

/** Compte les chambres du jour par statut ; une chambre sans ménage (null) ne compte pas. */
export function compterCases(menages: (MenageEcran | null)[]): Compteurs {
  const c: Compteurs = { afaire: 0, termine: 0, controle: 0 }
  for (const m of menages) if (m) c[m.statut]++
  return c
}

/**
 * Liste « À contrôler en premier » : les chambres terminées, les départs d'abord (un client arrive),
 * puis celle qui attend depuis le plus longtemps.
 */
export function aControlerEnPremier(menages: MenageEcran[]): MenageEcran[] {
  const temps = (m: MenageEcran) => (m.termine_a ? Date.parse(m.termine_a) : Infinity)
  return menages
    .filter((m) => m.statut === 'termine')
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === 'depart' ? -1 : 1
      return temps(a) - temps(b) || comparerNumeros(a.numero, b.numero)
    })
}

// ───────── Commentaire du contrôle ─────────

/** Le commentaire envoyé : les commentaires rapides (« Poussière, Vitres »), puis le texte libre, séparés par un point. */
export function composerCommentaire(rapides: string[], texte: string): string {
  return [rapides.join(', '), texte.trim()].filter(Boolean).join('. ')
}

/**
 * Inverse de composerCommentaire, pour « Modifier » : retrouve les commentaires rapides en tête du texte enregistré.
 * Si le début n'est pas fait de commentaires rapides connus, tout part dans le texte libre (rien n'est perdu).
 */
export function decomposerCommentaire(commentaire: string | null, connus: string[]): { rapides: string[]; texte: string } {
  if (!commentaire) return { rapides: [], texte: '' }
  const coupe = commentaire.indexOf('. ')
  const tete = coupe === -1 ? commentaire : commentaire.slice(0, coupe)
  const parties = tete.split(', ')
  if (parties.every((p) => connus.includes(p))) {
    return { rapides: parties, texte: coupe === -1 ? '' : commentaire.slice(coupe + 2) }
  }
  return { rapides: [], texte: commentaire }
}

// ───────── Fiche ouverte pendant un changement ─────────

type Statut = MenageEcran['statut']

/**
 * La saisie (note, commentaire) a été commencée sur une chambre `base` ('termine', ou 'controle' pour « Modifier »).
 * Si la chambre a changé d'état depuis (temps réel, refus du serveur), la saisie n'a plus de sens : renvoie le message
 * qui la remplace. null : la saisie reste valable. `actuel` null : la chambre n'a plus de ligne du jour.
 * `attendu` : statut que NOTRE action en cours va donner (changement optimiste) ; ce n'est pas un changement venu d'ailleurs.
 * Calculée à chaque rendu (jamais dans un effet) : elle ne peut pas être « sautée ».
 */
export function saisiePerimee(base: 'termine' | 'controle', actuel: Statut | null, attendu: Statut | null = null): string | null {
  if (actuel === null) return 'Cette chambre n’est plus dans la liste du jour.'
  if (actuel === base || actuel === attendu) return null
  if (actuel === 'afaire') return 'Cette chambre n’est plus à contrôler : elle est revenue à faire.'
  if (actuel === 'controle') return 'Cette chambre vient d’être contrôlée.'
  return null // contrôlée → terminée (renvoyée puis refaite) : la noter reste possible
}
