// Règle des petits messages (Toast), sans React : testée seule (tests/unite/file-toast.test.ts).
//
// Un seul message à l'écran. Le problème : un message avec un bouton (« Annuler » après « Terminé ») ne doit pas
// être chassé par un message d'information arrivé tout seul (une notification). D'où une place d'attente unique :
//  - message avec bouton à l'écran + nouveau message SANS bouton → le nouveau attend (il remplace un ancien en attente) ;
//  - nouveau message AVEC bouton → il remplace tout de suite (il vient du dernier geste de la personne) ;
//  - message sans bouton à l'écran → le nouveau le remplace ;
//  - à la fin d'un message (temps écoulé ou fermé), celui qui attend s'affiche.

export interface EtatToast<M> {
  /** Message à l'écran, ou null. */
  affiche: M | null
  /** Message en attente (un seul), ou null. */
  attente: M | null
}

export const ETAT_VIDE = { affiche: null, attente: null } as const

/** Un nouveau message arrive. */
export function recevoir<M extends { action?: unknown }>(etat: EtatToast<M>, nouveau: M): EtatToast<M> {
  if (etat.affiche?.action && !nouveau.action) return { affiche: etat.affiche, attente: nouveau }
  return { affiche: nouveau, attente: etat.attente }
}

/** Le message à l'écran se termine (temps écoulé ou fermé) : celui qui attend prend sa place. */
export function terminer<M>(etat: EtatToast<M>): EtatToast<M> {
  return { affiche: etat.attente, attente: null }
}
