'use client'
// Alertes sur le téléphone verrouillé (Web Push) : la partie qui parle au navigateur.
//
// Le navigateur donne à chaque appareil une adresse (endpoint) et deux clés. On les range dans la base
// (abonner_push) : la fonction `pousser` s'en sert pour envoyer chaque notification de la cloche.
// Rien ici ne lève d'erreur : une alerte qui ne s'active pas ne doit jamais bloquer l'application.
import { abonnerPush, avecLimite } from './actions'
import { estIOS, etatPush, memesOctets, octetsDeCle, type EtatPush } from './push-etat'
import { supabase } from './supabase'

const CLE = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ''
/** Temps laissé au navigateur et au serveur : au-delà, on abandonne sans bloquer l'écran. */
const DELAI_MS = 8000
/** À la déconnexion, on attend encore moins : elle ne doit jamais traîner à cause des alertes. */
const DELAI_OUBLI_MS = 3000

/**
 * Retire une ligne de la base sans passer par `appeler` : un refus (session déjà fermée) ne doit pas
 * déclencher l'annonce « session perdue » au milieu d'une déconnexion. Échec ignoré : le service de
 * notifications refusera l'envoi suivant et le serveur retirera la ligne de lui-même.
 */
async function retirerDeLaBase(endpoint: string): Promise<void> {
  try {
    await avecLimite(Promise.resolve(supabase.rpc('desabonner_push', { p_endpoint: endpoint })), DELAI_OUBLI_MS)
  } catch {
    // ignoré
  }
}

function saitRecevoir(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

async function abonnement(): Promise<PushSubscription | null> {
  const sw = await avecLimite(navigator.serviceWorker.ready, DELAI_MS)
  return sw.pushManager.getSubscription()
}

/** Où en est cet appareil (voir EtatPush). */
export async function lireEtatPush(): Promise<EtatPush> {
  if (typeof window === 'undefined') return 'indisponible'
  const recoit = saitRecevoir()
  let abonne = false
  if (recoit && CLE && Notification.permission === 'granted') {
    try {
      abonne = (await abonnement()) !== null
    } catch {
      abonne = false
    }
  }
  return etatPush({
    cle: CLE,
    saitRecevoir: recoit,
    ios: estIOS(navigator.userAgent, navigator.maxTouchPoints),
    permission: recoit ? Notification.permission : 'default',
    abonne,
  })
}

/** Abonne l'appareil (ou reprend son abonnement) et le range dans la base pour la personne connectée. */
async function abonnerEtRanger(): Promise<boolean> {
  const cle = octetsDeCle(CLE)
  const sw = await avecLimite(navigator.serviceWorker.ready, DELAI_MS)
  let ab = await sw.pushManager.getSubscription()
  // Abonnement pris avec une ancienne clé de l'hôtel : il ne recevrait plus rien, on le refait.
  // Certains navigateurs ne redonnent pas la clé (null) : on ne compare alors pas, l'abonnement est gardé.
  const ancienne = ab?.options.applicationServerKey
  if (ab && ancienne && !memesOctets(ancienne, cle)) {
    await retirerDeLaBase(ab.endpoint)
    await ab.unsubscribe()
    ab = null
  }
  ab ??= await avecLimite(sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle }), DELAI_MS)
  const j = ab.toJSON()
  if (!j.endpoint || !j.keys?.p256dh || !j.keys?.auth) return false
  const r = await abonnerPush(j.endpoint, j.keys.p256dh, j.keys.auth)
  return r.ok
}

/**
 * Bouton « Activer les alertes » : à appeler DANS le geste de la personne (le navigateur l'exige).
 * Rend le nouvel état de l'appareil.
 */
export async function activerPush(): Promise<EtatPush> {
  if (!CLE || !saitRecevoir()) return lireEtatPush()
  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return lireEtatPush()
    const ok = await abonnerEtRanger()
    return ok ? 'active' : 'a-activer'
  } catch {
    return lireEtatPush()
  }
}

/**
 * À l'ouverture de l'application, session ouverte : si cet appareil a déjà autorisé les alertes,
 * on le (re)range pour la personne connectée. Sans autorisation, on ne demande rien.
 */
export async function synchroniserPush(): Promise<void> {
  if (!CLE || !saitRecevoir() || Notification.permission !== 'granted') return
  try {
    await abonnerEtRanger()
  } catch {
    // tant pis : la cloche reste la référence
  }
}

/**
 * Déconnexion : cet appareil ne doit plus recevoir les alertes de la personne.
 * `prevenirServeur` : session encore valable, on retire aussi la ligne dans la base. Dans tous les cas
 * l'abonnement est défait sur l'appareil : le service de notifications refusera alors tout envoi, et le
 * serveur retirera la ligne de lui-même.
 */
export async function oublierPush(prevenirServeur: boolean): Promise<void> {
  if (!saitRecevoir()) return
  try {
    // getRegistration() répond tout de suite (rien si aucun service worker n'est enregistré), au contraire de
    // `ready` qui attendrait sans fin. On ne se fie pas à `controller` : il est absent après un rechargement
    // forcé de la page, alors que l'abonnement existe toujours.
    const sw = await avecLimite(navigator.serviceWorker.getRegistration(), DELAI_OUBLI_MS)
    const ab = sw ? await avecLimite(sw.pushManager.getSubscription(), DELAI_OUBLI_MS) : null
    if (!ab) return
    if (prevenirServeur) await retirerDeLaBase(ab.endpoint)
    await avecLimite(ab.unsubscribe(), DELAI_OUBLI_MS)
  } catch {
    // rien : la déconnexion continue
  }
}
