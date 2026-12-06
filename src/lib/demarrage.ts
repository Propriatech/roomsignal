// Décisions du démarrage du site, sans React ni réseau (testées dans tests/unite/demarrage.test.ts).
import type { Personne } from './actions'

export interface EtatDemarrage {
  /** getSession() a renvoyé une session. */
  sessionPresente: boolean
  /** getSession() a renvoyé une erreur (par exemple jeton expiré impossible à renouveler sans réseau). */
  erreurSession: boolean
  /** navigator.onLine */
  enLigne: boolean
}

/**
 * - 'sans-session' : rien de gardé sur l'appareil → écran de connexion ;
 * - 'garder'       : on ne peut pas vérifier maintenant (erreur ou hors ligne) → dernière personne connue ;
 * - 'resoudre'     : on demande à la base qui est connecté.
 * Une erreur de getSession ne veut PAS dire « déconnecté » : la session reste dans le stockage et
 * supabase-js la renouvellera au retour du réseau.
 */
export function decisionDemarrage(e: EtatDemarrage): 'sans-session' | 'garder' | 'resoudre' {
  if (e.erreurSession) return 'garder'
  if (!e.sessionPresente) return 'sans-session'
  if (!e.enLigne) return 'garder'
  return 'resoudre'
}

/** Reprend la dernière personne connue si elle correspond à la session (ou si la session est illisible). */
export function choisirPersonneGardee(gardee: Personne | null, idSession: string | undefined): Personne | null {
  if (!gardee) return null
  if (idSession === undefined) return gardee
  return gardee.id === idSession ? gardee : null
}

/**
 * Faut-il montrer « Votre code a changé… » sur l'écran de connexion après l'événement `evenement` ?
 * Oui pour un SIGNED_OUT que cet onglet n'a pas demandé alors que quelqu'un était connecté : c'est supabase-js
 * qui a effacé la session parce que le renouvellement du jeton a été définitivement refusé (code changé,
 * personne désactivée). Une déconnexion voulue ici (bouton, échec de connexion…) pose son propre avis.
 * Limite : une déconnexion faite dans un AUTRE onglet du même appareil donne aussi cet avis.
 */
export function avisSurSortie(e: { evenement: string; voulueIci: boolean; personneConnue: boolean }): boolean {
  return e.evenement === 'SIGNED_OUT' && !e.voulueIci && e.personneConnue
}
