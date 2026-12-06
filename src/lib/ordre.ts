// Types des écrans de la journée et règle d'ordre des chambres.
// Fichier sans React ni réseau : la règle se teste seule (tests/unite/ordre.test.ts).
import type { Database } from './types'

type Enums = Database['public']['Enums']

/**
 * Une chambre à faire (ou faite) aujourd'hui, telle que l'écran l'affiche :
 * les colonnes de la vue `menages_ordonnes` (mêmes noms qu'en base), plus le numéro, l'étage
 * et le nom du type de la chambre.
 */
export interface MenageEcran {
  id: string
  jour: string
  chambre_id: string
  /** Numéro de la chambre (« 110 »). */
  numero: string
  etage: number | null
  /** Nom du type de chambre (« Double »), null si la chambre n'a pas de type. */
  type_chambre: string | null
  personne_id: string
  /** Départ ou recouche. */
  type: Enums['type_menage']
  statut: Enums['statut_menage']
  priorite: number
  termine_a: string | null
  controle_a: string | null
  /** Note du contrôle, de 1 à 3. */
  note: number | null
  commentaire: string | null
  /** Motif donné par la contrôleuse quand elle renvoie la chambre. Gardé après « Terminé » : ne compte que si statut = afaire. */
  reprise_motif: string | null
  reprise_a: string | null
  /** Heure du « Client présent ». Gardée après « Terminé » : ne compte que si statut = afaire. */
  client_present_a: string | null
}

/** Un signalement du jour (table `signalements`). */
export interface Signalement {
  id: string
  chambre_id: string
  personne_id: string
  motifs: string[]
  detail: string | null
  photo_chemin: string | null
  cree_a: string
}

/** Vrai si la chambre est à faire et que le client est encore dedans. */
export const clientPresent = (m: MenageEcran) => m.statut === 'afaire' && m.client_present_a !== null
/** Vrai si la chambre est à faire parce que la contrôleuse l'a renvoyée. */
export const aReprendre = (m: MenageEcran) => m.statut === 'afaire' && m.reprise_motif !== null

/** Comparaison simple de deux textes (pas localeCompare) : même ordre que PostgreSQL pour des uuid et des dates ISO. */
const comparer = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Range la liste d'UNE personne, exactement comme la colonne `rang` de la vue `menages_ordonnes` :
 *  1. les chambres à faire, par `priorite` croissante, les « client présent » à la fin ;
 *  2. puis les chambres faites (terminées ou contrôlées), la plus récemment terminée d'abord ;
 *  à égalité, par id (comme la vue).
 * Une reprise n'est pas forcée en tête : elle y est parce que le serveur lui donne la plus petite priorité.
 * Sert à l'écran entre un appui et la réponse du serveur ; ensuite, l'ordre lu dans la vue fait foi.
 * Renvoie une nouvelle liste (celle reçue n'est pas modifiée).
 */
export function ordonner(menages: MenageEcran[]): MenageEcran[] {
  return [...menages].sort((a, b) => {
    const faiteA = a.statut !== 'afaire'
    const faiteB = b.statut !== 'afaire'
    if (faiteA !== faiteB) return faiteA ? 1 : -1
    if (!faiteA) {
      // Deux chambres à faire.
      const clientA = clientPresent(a)
      const clientB = clientPresent(b)
      if (clientA !== clientB) return clientA ? 1 : -1
      if (a.priorite !== b.priorite) return a.priorite - b.priorite
    } else {
      // Deux chambres faites : la plus récente d'abord, sans heure à la fin.
      const ta = a.termine_a
      const tb = b.termine_a
      if (ta !== tb) {
        if (ta === null) return 1
        if (tb === null) return -1
        // En temps (pas en texte) : « …50.304+00:00 » (optimiste) et « …50.304123+00:00 » (base) se comparent juste.
        return Date.parse(tb) - Date.parse(ta) || comparer(a.id, b.id)
      }
    }
    return comparer(a.id, b.id)
  })
}
