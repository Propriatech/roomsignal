// Alertes sur le téléphone verrouillé : la partie pure (sans navigateur), testée par Vitest.

/**
 * Où en est CET appareil :
 *  - indisponible : l'hôtel n'a pas réglé les clés d'envoi, ou le navigateur ne sait pas recevoir d'alertes ;
 *  - a-installer  : iPhone ou iPad ouvert dans Safari. Apple n'autorise les alertes que depuis l'icône de l'écran d'accueil ;
 *  - refuse       : la personne (ou le téléphone) a bloqué les alertes de ce site ;
 *  - active       : ce téléphone reçoit les alertes ;
 *  - a-activer    : tout est prêt, il reste à toucher « Activer ».
 */
export type EtatPush = 'indisponible' | 'a-installer' | 'refuse' | 'active' | 'a-activer'

export interface Appareil {
  /** Clé publique d'envoi de l'hôtel (NEXT_PUBLIC_VAPID_PUBLIC_KEY), vide si non réglée. */
  cle: string
  /** Le navigateur connaît le service worker, PushManager et Notification. */
  saitRecevoir: boolean
  /** iPhone ou iPad. */
  ios: boolean
  /** Réponse du navigateur à la question « ce site peut-il m'alerter ? ». */
  permission: 'default' | 'granted' | 'denied'
  /** Un abonnement existe déjà sur cet appareil. */
  abonne: boolean
}

export function etatPush(a: Appareil): EtatPush {
  if (!a.cle) return 'indisponible'
  if (!a.saitRecevoir) return a.ios ? 'a-installer' : 'indisponible'
  if (a.permission === 'denied') return 'refuse'
  if (a.permission === 'granted' && a.abonne) return 'active'
  return 'a-activer'
}

/** iPhone, iPad (y compris l'iPad qui se présente comme un Mac : il a un écran tactile). */
export function estIOS(agent: string, pointsTactiles: number): boolean {
  return /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && pointsTactiles > 1)
}

/** La clé publique (base64 « url ») en octets, comme l'attend pushManager.subscribe. */
export function octetsDeCle(cle: string): Uint8Array<ArrayBuffer> {
  const b64 = cle.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (cle.length % 4)) % 4)
  const brut = atob(b64)
  const octets = new Uint8Array(new ArrayBuffer(brut.length))
  for (let i = 0; i < brut.length; i++) octets[i] = brut.charCodeAt(i)
  return octets
}

/** Deux suites d'octets identiques ? (clé de l'abonnement existant contre clé actuelle de l'hôtel) */
export function memesOctets(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false
  const x = new Uint8Array(a)
  return x.length === b.length && x.every((v, i) => v === b[i])
}
