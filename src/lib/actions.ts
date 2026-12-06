// Toutes les actions du site vers Supabase, une fonction par action.
// Chacune renvoie le même genre de résultat, pour que les écrans n'aient qu'un cas à traiter :
//   { ok: true, donnees }                                  → l'action a réussi
//   { ok: false, raison: 'refuse',  message }              → le serveur dit non (message à afficher tel quel)
//   { ok: false, raison: 'reseau',  message }              → pas de réponse (pas de connexion)
//   { ok: false, raison: 'session', message }              → la session ne vaut plus rien (code changé, personne désactivée)
// Un refus peut porter un `code` stable, à tester dans le programme (jamais le texte du message) :
// l'erreur de la fonction `personnes` ('code_pris', 'code_faible'…) ou 'compte_existant'.
//
// Délais : aucun appel n'attend plus de DELAI_APPEL_MS. Une requête qui ne répond jamais (Wi-Fi d'accueil,
// connexion à moitié ouverte) devient « Pas de connexion » et les boutons se réactivent.
import {
  AuthRefreshDiscardedError,
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
  isAuthRetryableFetchError,
} from '@supabase/supabase-js'
import { estHistorique, type JourHistorique } from './historique'
import { supabase } from './supabase'
import type { Database } from './types'
import type { FonctionsRpc } from './types-rpc'

// ───────── Types partagés ─────────

export type Role = Database['public']['Enums']['role_personne']
export type ChoixMenage = Database['public']['Enums']['choix_menage']

/** La personne connectée. */
export interface Personne {
  id: string
  prenom: string
  role: Role
}

export type Resultat<T> =
  | { ok: true; donnees: T }
  | { ok: false; raison: 'refuse' | 'reseau' | 'session'; message: string; code?: string }

/** Une ligne de `preparation_du_jour`. `personne_id` peut être null (chambre sans personne) : voir types-rpc.ts. */
export type LignePreparation = FonctionsRpc['preparation_du_jour']['Returns'][number]

// ───────── Messages ─────────

export const MESSAGE_SESSION = 'Votre code a changé. Demandez le nouveau à la direction.'
/** Écran de connexion, après que la direction a changé SON propre code (déconnexion voulue, pas une perte de session). */
export const MESSAGE_CODE_CHANGE_SOI = 'Code changé. Connectez-vous avec le nouveau code.'
export const MESSAGE_RESEAU = 'Pas de connexion. Réessayez dans un instant.'
const MESSAGE_INTERDIT = 'Vous n’avez pas le droit de faire cette action.'
const MESSAGE_IMPREVU = 'L’action n’a pas abouti. Réessayez.'

// ───────── Délais ─────────

/**
 * Délai maximum d'un appel à la base (fonction SQL, lecture de la personne, fonction Edge, renouvellement du jeton).
 * Les fonctions répondent d'habitude en moins d'une seconde : 15 s laisse de la marge à un Wi-Fi lent, sans laisser
 * un bouton désactivé pour toujours.
 */
export const DELAI_APPEL_MS = 15_000

/**
 * La promesse, ou une erreur TimeoutError si elle n'a pas répondu dans le délai. Pour les appels de supabase-js
 * qui n'acceptent pas de signal d'arrêt (session, stockage) : la requête continue en arrière-plan, mais l'écran
 * n'attend plus. Quand un signal existe (fonctions SQL et Edge), il est préféré : il arrête vraiment la requête.
 */
export function avecLimite<T>(promesse: Promise<T>, ms: number): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout> | undefined
  const delai = new Promise<never>((_, echec) => {
    minuterie = setTimeout(() => echec(new DOMException('Délai dépassé.', 'TimeoutError')), ms)
  })
  return Promise.race([promesse, delai]).finally(() => clearTimeout(minuterie))
}

// ───────── Annonce « session perdue » ─────────
// Le fournisseur de session (session.tsx) écoute cette annonce : il déconnecte l'appareil et renvoie à /connexion.

const ecouteurs = new Set<() => void>()

/** S'abonne à l'annonce « session perdue ». Renvoie la fonction qui désabonne. */
export function quandSessionPerdue(ecouteur: () => void): () => void {
  ecouteurs.add(ecouteur)
  return () => ecouteurs.delete(ecouteur)
}

function annoncerSessionPerdue() {
  ecouteurs.forEach((ecouteur) => ecouteur())
}

// ───────── Qui est connecté ? ─────────

/** Levée quand la lecture n'a pas abouti (réseau absent, serveur en panne) : on ne sait pas qui est connecté. */
export class ErreurLecture extends Error {}

/** Vrai pour une erreur de transport : fetch a échoué, aucune réponse du serveur. */
export function estReseau(erreur: unknown, statut?: number): boolean {
  if (statut === 0) return true
  if (erreur instanceof TypeError) return true // « Failed to fetch » (Chrome), « Load failed » (Safari)
  const e = erreur as { name?: string; code?: string; message?: string } | null
  // Requête arrêtée au bout du délai (AbortSignal.timeout → TimeoutError ; arrêt manuel → AbortError).
  if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return true
  return !e?.code && /fetch|network|load failed|timed? ?out|abort/i.test(e?.message ?? '')
}

/**
 * La personne connectée sur cet appareil, ou null (pas de session, personne désactivée, code changé).
 *
 * Pourquoi par l'adresse du compte : le navigateur ne peut pas lire `personnes.compte_id` (colonne masquée),
 * et une contrôleuse ou la direction lit plusieurs lignes de `personnes`, donc « la ligne que je vois » ne
 * suffit pas. Or chaque compte de connexion a pour adresse `<id de la personne>@roomsignal.invalid` :
 * on en tire l'id, puis on lit cette ligne. Si la session ne vaut plus rien, la base ne renvoie rien → null.
 *
 * null SEULEMENT quand la lecture a réussi sans ligne (ou avec active = false) : c'est la seule preuve que la
 * session ne vaut plus rien. Toute autre erreur (réseau, serveur en panne, délai) lève ErreurLecture :
 * une panne passagère ne doit jamais déconnecter les appareils.
 */
export async function personneCourante(): Promise<Personne | null> {
  const { data } = await supabase.auth.getSession()
  const email = data.session?.user.email
  if (!email) return null
  const id = email.split('@')[0]
  const r = await supabase
    .from('personnes')
    .select('id, prenom, role, active')
    .eq('id', id)
    .abortSignal(AbortSignal.timeout(DELAI_APPEL_MS))
    .maybeSingle()
  if (r.error) throw new ErreurLecture(r.error.message)
  if (!r.data || !r.data.active) return null
  return { id: r.data.id, prenom: r.data.prenom, role: r.data.role }
}

/** Refus de droit : la session vaut-elle encore quelque chose ? Si non → 'session', sinon → 'refuse'.
 * Si on ne peut pas le savoir (lecture en échec) → 'reseau', jamais une déconnexion.
 * Exportée pour le stockage des photos (photo.ts), qui traduit ses refus de la même façon. */
export async function refusOuSession<T>(): Promise<Resultat<T>> {
  try {
    if (!(await personneCourante())) return sessionPerdue()
  } catch {
    return { ok: false, raison: 'reseau', message: MESSAGE_RESEAU }
  }
  return { ok: false, raison: 'refuse', message: MESSAGE_INTERDIT }
}

function sessionPerdue<T>(): Resultat<T> {
  annoncerSessionPerdue()
  return { ok: false, raison: 'session', message: MESSAGE_SESSION }
}

const reseau = <T>(): Resultat<T> => ({ ok: false, raison: 'reseau', message: MESSAGE_RESEAU })

/**
 * Renouvelle le jeton de connexion (il dure 1 h ; supabase-js le renouvelle d'habitude tout seul, mais un téléphone
 * qui se réveille ou une horloge décalée peuvent présenter un jeton expiré).
 *   'ok'       → jeton neuf, on peut rejouer l'appel ;
 *   'invalide' → la session est refusée (code changé, personne désactivée…) ;
 *   'reseau'   → pas de réponse (réseau, serveur en panne, délai) : surtout pas de déconnexion.
 */
async function renouvelerJeton(): Promise<'ok' | 'invalide' | 'reseau'> {
  try {
    const { data, error } = await avecLimite(supabase.auth.refreshSession(), DELAI_APPEL_MS)
    if (!error) return data.session ? 'ok' : 'invalide'
    // Un autre onglet a renouvelé le jeton au même moment : le sien est gardé, on peut rejouer.
    if (error instanceof AuthRefreshDiscardedError) return 'ok'
    if (isAuthRetryableFetchError(error) || estReseau(error, error.status)) return 'reseau'
    return 'invalide'
  } catch {
    return 'reseau' // délai dépassé, ou fetch a levé une erreur
  }
}

// ───────── Appel d'une fonction SQL (RPC) ─────────

// Types des fonctions SQL, nullités corrigées à la main (types-rpc.ts) : aucun `as string` aux appels.
type Rpc = FonctionsRpc
type NomRpc = keyof Rpc & keyof Database['public']['Functions']

type ReponseRpc =
  | { data: unknown; error: { code?: string; message: string } | null; status: number }
  | { leve: unknown } // supabase-js a levé une erreur au lieu de répondre

/** Un appel, borné par DELAI_APPEL_MS. Ne lève jamais. */
async function executerRpc<N extends NomRpc>(nom: N, args: Rpc[N]['Args']): Promise<ReponseRpc> {
  try {
    // Le seul endroit où les arguments corrigés (null permis) rejoignent le type généré de supabase-js.
    const argsGeneres = args as Database['public']['Functions'][N]['Args']
    return await supabase.rpc(nom, argsGeneres).abortSignal(AbortSignal.timeout(DELAI_APPEL_MS))
  } catch (e) {
    return { leve: e }
  }
}

/** Jeton refusé par PostgREST (expiré, invalide) : PGRST301, PGRST302, PGRST303…, ou HTTP 401. */
function jetonRefuse(r: ReponseRpc): boolean {
  if ('leve' in r || !r.error || estReseau(r.error, r.status)) return false
  return !!r.error.code?.startsWith('PGRST3') || r.status === 401
}

/** Le seul endroit qui traduit les erreurs des fonctions SQL. */
async function appeler<N extends NomRpc, T = Rpc[N]['Returns']>(nom: N, args: Rpc[N]['Args']): Promise<Resultat<T>> {
  let r = await executerRpc(nom, args)
  if (jetonRefuse(r)) {
    // PostgREST vérifie le jeton AVANT d'exécuter la fonction : un appel refusé pour jeton invalide n'a rien fait.
    // On peut donc renouveler le jeton et rejouer l'appel UNE fois sans risquer de faire l'action deux fois.
    const renouvellement = await renouvelerJeton()
    if (renouvellement === 'reseau') return reseau()
    if (renouvellement === 'invalide') return refusOuSession()
    r = await executerRpc(nom, args)
    if (jetonRefuse(r)) return refusOuSession() // toujours refusé : on vérifie la session avant de déconnecter
  }
  if ('leve' in r) {
    if (estReseau(r.leve)) return reseau()
    return { ok: false, raison: 'refuse', message: MESSAGE_IMPREVU }
  }
  const erreur = r.error
  if (!erreur) return { ok: true, donnees: r.data as T }
  if (estReseau(erreur, r.status)) return reseau()
  // Refus de droit : aussi ce que renvoie une session dont la personne a changé de code ou été désactivée.
  if (erreur.code === '42501') return refusOuSession()
  // Refus métier : la phrase du serveur est faite pour être affichée.
  if (erreur.code === 'P0001') return { ok: false, raison: 'refuse', message: erreur.message }
  return { ok: false, raison: 'refuse', message: MESSAGE_IMPREVU }
}

// ───────── Journée (employé, contrôleuse, direction) ─────────

/** Le jour de l'hôtel (AAAA-MM-JJ, dans son fuseau). À utiliser plutôt que l'horloge de l'appareil. */
export const aujourdHui = () => appeler('aujourd_hui', {})

export const terminer = (menageId: string) => appeler('terminer', { p_menage: menageId })
export const annulerTerminer = (menageId: string) => appeler('annuler_terminer', { p_menage: menageId })
export const clientPresent = (menageId: string, present: boolean) =>
  appeler('client_present', { p_menage: menageId, p_present: present })
/** Renvoie l'id du signalement. Un texte vide est enregistré comme absent par le serveur. */
export const signaler = (chambreId: string, motifs: string[], detail: string | null, photo: string | null) =>
  appeler('signaler', { p_chambre: chambreId, p_motifs: motifs, p_detail: detail ?? '', p_photo: photo ?? '' })
export const controler = (menageId: string, note: number, commentaire: string | null) =>
  appeler('controler', { p_menage: menageId, p_note: note, p_commentaire: commentaire ?? '' })
export const renvoyer = (menageId: string, motif: string) => appeler('renvoyer', { p_menage: menageId, p_motif: motif })
export const deplacerPriorite = (menageId: string, rang: number) =>
  appeler('deplacer_priorite', { p_menage: menageId, p_rang: rang })

// ───────── Notifications (tous les rôles) ─────────

/** Une ligne de la cloche (`mes_notifications`). `chambre_id` peut être null : voir types-rpc.ts. */
export type LigneNotification = FonctionsRpc['mes_notifications']['Returns'][number]

/** Notifications adressées à la personne connectée, d'hier et d'aujourd'hui, la plus récente d'abord (30 au plus). */
export const mesNotifications = (limite = 30) => appeler('mes_notifications', { p_limite: limite })
/**
 * Marque lues les notifications de la cloche créées jusqu'à `jusquA` (heure `cree_a` de la plus récente affichée),
 * pour ne pas marquer une notification arrivée sans avoir été vue. null : toutes. Renvoie le nombre de marques ajoutées.
 */
export const marquerLues = (jusquA: string | null = null) => appeler('marquer_lues', { p_jusqu_a: jusquA })

// ───────── Alertes sur le téléphone verrouillé (voir push.ts) ─────────

/** Enregistre ce téléphone pour la personne connectée (adresse et clés données par le navigateur). */
export const abonnerPush = (endpoint: string, p256dh: string, auth: string) =>
  appeler('abonner_push', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth })

// ───────── Réglages des chambres (direction) ─────────

/** Renvoie le nombre de chambres créées ou réactivées. `etage` null = sans étage. */
export const creerChambres = (nombre: number, premier: number, etage: number | null, typeId: string) =>
  appeler('creer_chambres', { p_nombre: nombre, p_premier: premier, p_etage: etage, p_type: typeId })
export const modifierChambre = (chambreId: string, typeId: string) =>
  appeler('modifier_chambre', { p_chambre: chambreId, p_type: typeId })
export const retirerChambre = (chambreId: string) => appeler('retirer_chambre', { p_chambre: chambreId })
/** Renvoie l'id du nouveau type. */
export const ajouterType = (nom: string) => appeler('ajouter_type', { p_nom: nom })
export const supprimerType = (typeId: string) => appeler('supprimer_type', { p_type: typeId })

// ───────── Préparer la journée (direction) ─────────

export const preparationDuJour = (jour: string) => appeler('preparation_du_jour', { p_jour: jour })
/** `personneId` null : chambre sans personne (le choix « rien » l'ignore de toute façon). */
export const preparer = (jour: string, chambreId: string, choix: ChoixMenage, personneId: string | null) =>
  appeler('preparer', { p_jour: jour, p_chambre: chambreId, p_choix: choix, p_personne: personneId })
export const annulerPreparation = (jour: string) => appeler('annuler_preparation', { p_jour: jour })
/** Renvoie le nombre de personnes prévenues. */
export const envoyerPreparation = (jour: string) => appeler('envoyer_preparation', { p_jour: jour })

// ───────── Historique (direction) ─────────

/**
 * Les `jours` derniers jours passés ayant eu du ménage (30 par défaut, 90 au plus), le plus récent d'abord.
 * Le type généré est `Json` : la réponse est contrôlée (estHistorique), une forme inattendue devient un échec.
 */
export async function historique(jours = 30): Promise<Resultat<JourHistorique[]>> {
  const r = await appeler('historique', { p_jours: jours })
  if (!r.ok) return r
  if (!estHistorique(r.donnees)) return { ok: false, raison: 'refuse', message: MESSAGE_IMPREVU }
  return { ok: true, donnees: r.donnees }
}

// ───────── Fonction Edge `personnes` ─────────

export const MESSAGE_COMPTE_EXISTANT = 'Un compte existe déjà : connectez-vous avec votre code.'

const MESSAGES_PERSONNES: Record<string, string> = {
  requete: 'La demande est incomplète. Vérifiez le prénom et le code.',
  code_faible: 'Ce code est trop facile à deviner (comme 123456 ou 000000) : choisissez-en un autre.',
  code_pris: 'Ce code est déjà pris : choisissez-en un autre.',
  introuvable: 'Cette personne n’existe plus ou est déjà désactivée.',
  soi_meme: 'Vous ne pouvez pas vous désactiver vous-même.',
}

/** Un appel de la fonction Edge `personnes`, borné par DELAI_APPEL_MS. null : aucune réponse. */
async function executerPersonnes(corps: Record<string, unknown>): Promise<{ data: unknown; error: unknown } | null> {
  try {
    return await supabase.functions.invoke('personnes', { body: corps, signal: AbortSignal.timeout(DELAI_APPEL_MS) })
  } catch {
    return null
  }
}

/** 401 de la passerelle : le jeton est refusé AVANT que la fonction ne tourne (elle ne renvoie jamais 401 elle-même). */
const refuseParPasserelle = (r: { error: unknown }) =>
  r.error instanceof FunctionsHttpError && (r.error.context as Response).status === 401

/** Le seul endroit qui traduit les erreurs de la fonction Edge `personnes`. */
async function appelerPersonnes<T>(corps: Record<string, unknown>, sansSession = false): Promise<Resultat<T>> {
  let r = await executerPersonnes(corps)
  if (r && refuseParPasserelle(r)) {
    // Rien n'a été exécuté (refus de la passerelle) : on renouvelle le jeton et on rejoue UNE fois, sans risque.
    const renouvellement = await renouvelerJeton()
    if (renouvellement === 'reseau') return reseau()
    if (renouvellement === 'invalide') return refusOuSession()
    r = await executerPersonnes(corps)
    if (r && refuseParPasserelle(r)) return refusOuSession()
  }
  if (!r) return reseau()
  if (!r.error) return { ok: true, donnees: r.data as T }
  if (r.error instanceof FunctionsFetchError || r.error instanceof FunctionsRelayError) return reseau()
  if (r.error instanceof FunctionsHttpError) {
    const reponse = r.error.context as Response
    const json = (await reponse.json().catch(() => ({}))) as { erreur?: string }
    if (json.erreur === 'interdit') {
      if (sansSession) return { ok: false, raison: 'refuse', code: 'compte_existant', message: MESSAGE_COMPTE_EXISTANT }
      return refusOuSession()
    }
    const message = json.erreur ? MESSAGES_PERSONNES[json.erreur] : undefined
    if (message) return { ok: false, raison: 'refuse', code: json.erreur, message }
  }
  return { ok: false, raison: 'refuse', message: MESSAGE_IMPREVU }
}

/** Direction : crée une personne. Sans code choisi, le serveur en tire un. Renvoie l'id et le code (à montrer une fois). */
export const creerPersonne = (prenom: string, role: Role, code?: string) =>
  appelerPersonnes<{ id: string; code: string }>({ action: 'creer', prenom, role, code })
/** Direction : donne un nouveau code (choisi ou tiré). L'ancienne session de la personne s'arrête. */
export const changerCode = (id: string, code?: string) =>
  appelerPersonnes<{ code: string }>({ action: 'changer_code', id, code })
/** Direction : désactive une personne (elle reste dans l'historique). */
export const desactiverPersonne = (id: string) => appelerPersonnes<Record<string, never>>({ action: 'desactiver', id })
/** Sans session, à l'installation : crée le compte de la direction. Ensuite, se connecter avec ce code.
 * Refus `code: 'compte_existant'` : quelqu'un existe déjà, il faut se connecter. */
export const premierCompte = (prenom: string, code: string) =>
  appelerPersonnes<{ id: string }>({ action: 'premier_compte', prenom, code }, true)

/** Sans session : la base est-elle encore vide (afficher l'écran « premier compte ») ? */
export async function etatInstallation(): Promise<Resultat<{ premierComptePossible: boolean }>> {
  const r = await appelerPersonnes<{ premier_compte_possible: boolean }>({ action: 'etat' }, true)
  if (!r.ok) return r
  return { ok: true, donnees: { premierComptePossible: r.donnees.premier_compte_possible === true } }
}
