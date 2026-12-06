// Outils partagés des fonctions Edge `connexion` et `personnes`.
// TypeScript pur, sans import ni API propre à Deno : ce fichier est aussi importé par Vitest (tests/unite).
// Il ne lit aucun secret lui-même : le secret est toujours passé en paramètre.

/** Fenêtre glissante du blocage : 15 minutes. */
export const FENETRE_MS = 15 * 60 * 1000
/** Échecs tolérés par appareil dans la fenêtre : le 6e appel est refusé. */
export const MAX_APPAREIL = 5
/** Échecs tolérés par adresse IP dans la fenêtre : le 31e appel est refusé. */
export const MAX_IP = 30
/**
 * Échecs tolérés pour tout l'hôtel (toutes IP et tous appareils confondus) dans la fenêtre.
 * Au-delà, toute NOUVELLE connexion est refusée jusqu'à ce que le compteur redescende : c'est le
 * filet si l'IP ou l'appareil pouvaient être changés à volonté. Les appareils déjà connectés ne sont
 * pas touchés (leur session ne repasse pas par la fonction `connexion`) : voulu.
 */
export const MAX_GLOBAL = 300
/** Longueur maximale de l'identifiant d'appareil envoyé par le site. */
export const MAX_APPAREIL_LONGUEUR = 100
/** Domaine des comptes Auth techniques : <id personne>@roomsignal.invalid. */
export const DOMAINE_COMPTES = '@roomsignal.invalid'

export const ROLES = ['employe', 'controleuse', 'direction'] as const
export type Role = (typeof ROLES)[number]

/** Un échec de connexion enregistré. */
export interface Tentative {
  appareil: string
  ip: string
  cree_a: string // horodatage ISO
}

export type Decision =
  | { bloque: true; jusqua: string }
  /** essais_restants : ce qu'il restera à l'appareil si l'appel en cours échoue. */
  | { bloque: false; essais_restants: number }

/**
 * Début de la fenêtre : une tentative compte si `cree_a >= debutFenetre(maintenant)` (borne incluse, partout).
 * `maintenant` est l'horodatage posé PAR LA BASE sur la ligne de l'appel en cours : une seule horloge.
 */
export function debutFenetre(maintenant: Date): Date {
  return new Date(maintenant.getTime() - FENETRE_MS)
}

/**
 * Décide si un appel de connexion est bloqué, AVANT toute vérification du code.
 * `tentatives` : TOUS les échecs enregistrés, sauf l'appel en cours (les trop vieux sont filtrés ici).
 * Une ligne datée APRÈS `maintenant` (appel simultané enregistré juste après) compte aussi : il n'y a pas de
 * borne haute, sinon deux appels parallèles pourraient chacun ignorer l'autre.
 * Bloqué si, depuis `maintenant − 15 min` (borne incluse) :
 * l'appareil a déjà 5 échecs, ou l'IP 30, ou l'ensemble 300.
 * `jusqua` : dernier instant du blocage. Avec la borne incluse, l'appel est encore refusé à `jusqua`
 * et accepté juste après. Si plusieurs limites bloquent, la plus tardive.
 */
export function decider(tentatives: Tentative[], appareil: string, ip: string, maintenant: Date): Decision {
  const debut = debutFenetre(maintenant).getTime()
  const dansFenetre = tentatives
    .map((t) => ({ ...t, ms: Date.parse(t.cree_a) }))
    .filter((t) => Number.isFinite(t.ms) && t.ms >= debut)

  const parAppareil = dansFenetre.filter((t) => t.appareil === appareil).map((t) => t.ms).sort((a, b) => a - b)
  const parIp = dansFenetre.filter((t) => t.ip === ip).map((t) => t.ms).sort((a, b) => a - b)
  const toutes = dansFenetre.map((t) => t.ms).sort((a, b) => a - b)

  // Avec n échecs (n ≥ seuil), le compteur repasse sous le seuil quand l'échec n° (n − seuil) sort
  // de la fenêtre ; avec exactement `seuil` échecs, c'est le plus ancien.
  const fin = (liste: number[], seuil: number): number | null =>
    liste.length >= seuil ? liste[liste.length - seuil] + FENETRE_MS : null

  const finAppareil = fin(parAppareil, MAX_APPAREIL)
  const finIp = fin(parIp, MAX_IP)
  const finGlobale = fin(toutes, MAX_GLOBAL)
  if (finAppareil !== null || finIp !== null || finGlobale !== null) {
    return { bloque: true, jusqua: new Date(Math.max(finAppareil ?? 0, finIp ?? 0, finGlobale ?? 0)).toISOString() }
  }
  return { bloque: false, essais_restants: Math.max(0, MAX_APPAREIL - (parAppareil.length + 1)) }
}

/** Un code est exactement 6 chiffres ASCII. */
export function codeValide(code: unknown): code is string {
  return typeof code === 'string' && /^[0-9]{6}$/.test(code)
}

/** Identifiant d'appareil acceptable : chaîne non vide d'au plus 100 caractères. */
export function appareilValide(appareil: unknown): appareil is string {
  return typeof appareil === 'string' && appareil.length > 0 && appareil.length <= MAX_APPAREIL_LONGUEUR
}

/** Suite évidente : six chiffres identiques, ou suite croissante ou décroissante (123456, 987654…). */
export function codeEvident(code: string): boolean {
  const c = [...code].map(Number)
  const ecarts = c.slice(1).map((x, i) => x - c[i])
  return ecarts.every((e) => e === 0) || ecarts.every((e) => e === 1) || ecarts.every((e) => e === -1)
}

/** Code à 6 chiffres tiré au hasard (tirage uniforme, sans biais de modulo), jamais une suite évidente. */
export function genererCode(): string {
  const tampon = new Uint32Array(1)
  const limite = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000
  for (;;) {
    crypto.getRandomValues(tampon)
    if (tampon[0] >= limite) continue
    const code = String(tampon[0] % 1_000_000).padStart(6, '0')
    if (!codeEvident(code)) return code
  }
}

/** Empreinte du code : HMAC-SHA256 (clé = secret, message = code), en hexadécimal minuscule. */
export async function empreinte(code: string, secret: string): Promise<string> {
  if (!secret) throw new Error('secret absent')
  const enc = new TextEncoder()
  const cle = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cle, enc.encode(code)))
  return [...signature].map((o) => o.toString(16).padStart(2, '0')).join('')
}

/**
 * Première adresse de l'en-tête x-forwarded-for (réécrit par la passerelle Supabase), sinon null.
 * null → la fonction répond 400 : on ne range jamais tout le monde dans un même compteur « inconnue ».
 */
export function ipDe(xForwardedFor: string | null): string | null {
  const premiere = xForwardedFor?.split(',')[0]?.trim()
  return premiere ? premiere.slice(0, 100) : null
}

/** Prénom acceptable : chaîne, 1 à 50 caractères une fois les espaces du bord retirés. */
export function prenomPropre(prenom: unknown): string | null {
  if (typeof prenom !== 'string') return null
  const p = prenom.trim()
  return p.length > 0 && p.length <= 50 ? p : null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function uuidValide(id: unknown): id is string {
  return typeof id === 'string' && UUID.test(id)
}

/** En-têtes CORS : le site est servi depuis une autre origine que les fonctions. */
export const CORS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/** Réponse JSON avec les en-têtes CORS. */
export function reponse(statut: number, corps: unknown): Response {
  return new Response(JSON.stringify(corps), {
    status: statut,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  })
}

/** Réponse à la requête préalable du navigateur (OPTIONS). */
export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS })
}

/** Lit le corps JSON d'une requête ; renvoie null s'il n'est pas un objet JSON. */
export async function lireCorps(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const corps = await req.json()
    return corps && typeof corps === 'object' && !Array.isArray(corps) ? (corps as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// ───────── Alertes sur le téléphone (fonction `pousser`) ─────────

/** Services de notifications acceptés : même liste que prive.endpoint_push_valide (migration 0016). */
const SERVICES_PUSH = ['push.apple.com', 'fcm.googleapis.com', 'push.services.mozilla.com', 'notify.windows.com']

/** L'adresse est-elle celle d'un service de notifications connu, en https, sans port ni identifiants ? */
export function endpointPushValide(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  let u: URL
  try {
    u = new URL(endpoint)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false
  return SERVICES_PUSH.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`))
}

/** Longueur maximale du texte affiché sur l'écran verrouillé. */
export const MAX_TEXTE_PUSH = 300

/** Corps du message envoyé au téléphone (lu par public/sw.js). */
export function messagePush(id: string, texte: string): string {
  const court = texte.length > MAX_TEXTE_PUSH ? `${texte.slice(0, MAX_TEXTE_PUSH - 1)}…` : texte
  return JSON.stringify({ id, titre: 'RoomSignal', texte: court })
}
