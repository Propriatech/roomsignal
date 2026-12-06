// Règles de l'onglet « Préparer la journée » de la direction : résumé (compteurs, répartition), textes du pied
// et des messages, contrôle du jour choisi, effet d'une modification sur une ligne (changement optimiste).
// Fichier sans React ni réseau : testé seul (tests/unite/preparer.test.ts).
import type { ChoixMenage } from '@/lib/actions'
import { dateLongue, decaler, heure, jourDans } from '@/lib/jour'
import type { MenageEcran } from '@/lib/ordre'
import { pluriel } from '@/lib/texte'

/** Ce que l'écran sait d'une chambre préparée (mêmes noms que `preparation_du_jour`). */
export interface LigneChoix {
  chambre_id: string
  choix: ChoixMenage
  /** null : personne choisie (toujours null pour « rien »). */
  personne_id: string | null
  /** Vrai : cette ligne n'est pas encore chez le personnel (voir le rapport de la tâche 6). */
  en_attente: boolean
}

/** Ce qu'un changement pose sur une ligne. */
export type ValeurLigne = Pick<LigneChoix, 'choix' | 'personne_id' | 'en_attente'>

/** Le jour de préparation au plus loin, compté depuis aujourd'hui (le serveur refuse au-delà). */
export const JOURS_MAX = 60

// ───────── Résumé ─────────

export interface Resume {
  departs: number
  recouches: number
  /** Chambres « rien » (sans ménage). */
  sans: number
  /** Chambres à faire de chaque personne (ceux qui n'en ont aucune n'y sont pas), rangées par prénom. */
  parPersonne: { prenom: string; chambres: number; departs: number }[]
  /** Lignes pas encore chez le personnel : c'est le nombre affiché sur « Envoyer aux équipes (n) ». */
  enAttente: number
}

/** Compteurs et répartition de ce qui est affiché, brouillon compris. */
export function resumer(lignes: LigneChoix[], prenomDe: (id: string) => string): Resume {
  const r: Resume = { departs: 0, recouches: 0, sans: 0, parPersonne: [], enAttente: 0 }
  const parId = new Map<string, { chambres: number; departs: number }>()
  for (const l of lignes) {
    if (l.en_attente) r.enAttente++
    if (l.choix === 'rien') {
      r.sans++
      continue // une chambre sans ménage ne compte pour personne
    }
    if (l.choix === 'depart') r.departs++
    else r.recouches++
    if (!l.personne_id) continue // à faire, mais personne n'est encore choisi
    const p = parId.get(l.personne_id) ?? { chambres: 0, departs: 0 }
    p.chambres++
    if (l.choix === 'depart') p.departs++
    parId.set(l.personne_id, p)
  }
  r.parPersonne = [...parId.entries()]
    .map(([id, p]) => ({ prenom: prenomDe(id), ...p }))
    .sort((a, b) => a.prenom.localeCompare(b.prenom, 'fr'))
  return r
}

/**
 * Une chambre déjà faite aujourd'hui ne change plus : la ligne montre ce qui est vraiment chez le personnel
 * (type et personne de la ligne du jour), jamais un brouillon resté dessus, et ne compte pas « en attente »
 * (l'envoi ne s'y appliquerait pas).
 */
export function figerSiFaite<T extends LigneChoix>(l: T, menage: MenageEcran | null): T {
  if (!menage || (menage.statut !== 'termine' && menage.statut !== 'controle')) return l
  return { ...l, choix: menage.type, personne_id: menage.personne_id, en_attente: false }
}

// ───────── Textes ─────────

/** « jeudi 3 décembre », « mardi 1er décembre » (sans majuscule, pour le milieu d'une phrase). */
export function jourEnPhrase(jour: string): string {
  const d = dateLongue(jour).replace(/^(\S+) 1 /, '$1 1er ')
  return d.charAt(0).toLowerCase() + d.slice(1)
}

/**
 * Texte du pied : jamais envoyée, n chambres en attente, ou heure du dernier envoi.
 * L'heure dit aussi le jour quand l'envoi n'a pas été fait le jour affiché :
 * « aujourd’hui à », « hier à », « le lundi 30 novembre à ».
 */
export function textePied({
  enAttente,
  envoyeeA,
  fuseau,
  jour,
  aujourdhui,
}: {
  enAttente: number
  envoyeeA: string | null
  fuseau: string
  /** Jour affiché. */
  jour: string
  aujourdhui: string
}): string {
  if (envoyeeA === null) return 'Liste pas encore envoyée'
  if (enAttente > 0) {
    const s = enAttente > 1 ? 's' : ''
    return `${enAttente} chambre${s} modifiée${s}, pas encore envoyée${s}`
  }
  const jourEnvoi = jourDans(fuseau, new Date(envoyeeA))
  const quand =
    jourEnvoi === jour
      ? ''
      : jourEnvoi === aujourdhui
        ? 'aujourd’hui '
        : jourEnvoi === decaler(aujourdhui, -1)
          ? 'hier '
          : `le ${jourEnPhrase(jourEnvoi)} `
  return `Liste envoyée ${quand}à ${heure(envoyeeA, fuseau)}. Aucun changement en attente.`
}

/** Titre de l'onglet : « Préparer la journée » pour aujourd'hui, « Préparer le jeudi 3 décembre » sinon. */
export function titrePreparer(jour: string, aujourdhui: string): string {
  return jour === aujourdhui ? 'Préparer la journée' : `Préparer le ${jourEnPhrase(jour)}`
}

/** Message après un envoi réussi. `prevenues` : le nombre renvoyé par le serveur. */
export function texteEnvoi({
  futur,
  jour,
  prevenues,
  dejaEnvoyee,
}: {
  futur: boolean
  jour: string
  prevenues: number
  /** Le jour avait-il déjà été envoyé avant cet envoi ? */
  dejaEnvoyee: boolean
}): string {
  if (futur) return `Liste du ${jourEnPhrase(jour)} enregistrée. Les équipes la verront ce jour-là.`
  // Jour déjà envoyé et personne de prévenu : le serveur n'a rien changé.
  if (prevenues === 0 && dejaEnvoyee) return 'Aucun changement à envoyer.'
  if (prevenues === 0) return 'Liste envoyée.'
  return `Liste envoyée. ${pluriel(prevenues, 'personne prévenue', 'personnes prévenues')}, une seule fois.`
}

/** Envoi annulé parce qu'un changement cliqué avant lui n'a pas été enregistré. */
export const MESSAGE_ENVOI_ANNULE = 'Un changement n’a pas été enregistré : vérifiez la liste avant d’envoyer.'

/** Un seul message pour plusieurs changements perdus faute de réseau. */
export function texteReseau(n: number): string {
  return n > 1
    ? `Pas de connexion : ${n} changements n’ont pas été enregistrés.`
    : 'Pas de connexion : 1 changement n’a pas été enregistré.'
}

/**
 * Le numéro de la chambre nommée par un refus du serveur, ou null. Messages connus (tâche 6) :
 * « La chambre 104 n’a personne : choisissez qui la fait. »,
 * « La personne prévue pour la chambre 104 n’est plus active. »,
 * « La chambre 104 est déjà faite : elle reste telle quelle. »
 */
export function chambreRefusee(message: string): string | null {
  return /\bchambre ([^\s:.,;]+)/.exec(message)?.[1] ?? null
}

// ───────── Jour choisi ─────────

/**
 * Le jour lu dans l'adresse ou le champ date, s'il est préparable : format AAAA-MM-JJ, date réelle,
 * entre aujourd'hui et aujourd'hui + 60 jours. Sinon null (l'écran revient alors à aujourd'hui).
 */
export function jourValide(valeur: string | null | undefined, aujourdhui: string): string | null {
  if (!valeur || !/^\d{4}-\d{2}-\d{2}$/.test(valeur)) return null
  // Date impossible (30 février) : le calendrier la décale, elle ne retombe donc pas sur elle-même.
  if (decaler(valeur, 0) !== valeur) return null
  // Même format partout : la comparaison de textes suit l'ordre des dates.
  if (valeur < aujourdhui || valeur > decaler(aujourdhui, JOURS_MAX)) return null
  return valeur
}

// ───────── Modification d'une ligne ─────────

/** Ce que la direction change sur une ligne : le ménage, ou la personne. */
export type Modif = { choix: ChoixMenage } | { personneId: string }

/**
 * La ligne après la modification, telle qu'elle partira au serveur (et s'affiche en attendant sa réponse).
 * - « Rien » efface la personne (le serveur l'ignore de toute façon) ;
 * - passer de « Rien » à un ménage reprend `proposee` (la personne proposée avant, si elle peut encore en recevoir),
 *   sinon la liste reste sur « Choisir… » (null) ;
 * - entre « Départ » et « Recouche », la personne de la ligne reste.
 */
export function nouvelleValeur(l: LigneChoix, modif: Modif, proposee: string | null): ValeurLigne {
  if ('personneId' in modif) return { choix: l.choix, personne_id: modif.personneId, en_attente: true }
  if (modif.choix === 'rien') return { choix: 'rien', personne_id: null, en_attente: true }
  return { choix: modif.choix, personne_id: l.personne_id ?? proposee, en_attente: true }
}
