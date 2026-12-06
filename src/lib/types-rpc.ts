// Corrections à la main des types générés (types.ts) pour les fonctions SQL.
//
// `supabase gen types` ne sait pas qu'un argument SQL sans valeur par défaut peut recevoir null, ni qu'une
// colonne renvoyée peut être null : il écrit `string` là où la fonction accepte ou renvoie null. Plutôt que
// de forcer le type à chaque appel (`as string`), on redit ici, une fois, la vérité pour ces cas-là.
// À relire après chaque `supabase gen types` : si une fonction change de signature, la corriger ici aussi.
import type { Database } from './types'

type Generees = Database['public']['Functions']
/** T dont les champs de R remplacent ceux du même nom. */
type Remplacer<T, R> = Omit<T, keyof R> & R

interface Corrections {
  /** p_etage null : chambres sans étage (et une chambre réactivée garde le sien). */
  creer_chambres: Remplacer<Generees['creer_chambres'], { Args: Remplacer<Generees['creer_chambres']['Args'], { p_etage: number | null }> }>
  /** p_personne null : chambre sans personne (le choix « rien » l'ignore). */
  preparer: Remplacer<Generees['preparer'], { Args: Remplacer<Generees['preparer']['Args'], { p_personne: string | null }> }>
  /** p_jusqu_a null : toutes les notifications. */
  marquer_lues: Remplacer<Generees['marquer_lues'], { Args: { p_jusqu_a?: string | null } }>
  /** personne_id null : chambre sans personne. */
  preparation_du_jour: Remplacer<
    Generees['preparation_du_jour'],
    { Returns: Remplacer<Generees['preparation_du_jour']['Returns'][number], { personne_id: string | null }>[] }
  >
  /** chambre_id null : notification qui ne porte pas sur une chambre. */
  mes_notifications: Remplacer<
    Generees['mes_notifications'],
    { Returns: Remplacer<Generees['mes_notifications']['Returns'][number], { chambre_id: string | null }>[] }
  >
}

/** Les fonctions SQL appelées par le site, avec les bonnes nullités. */
export type FonctionsRpc = Remplacer<Generees, Corrections>
