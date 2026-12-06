// Photos des signalements : réduire la photo dans le navigateur, la déposer dans le stockage, obtenir un lien pour l'afficher.
//
// Le stockage Supabase a un « seau » privé, `signalements` (migration 0013) :
//   • nom d'un fichier : AAAA-MM-JJ/<id de la chambre>/<uuid>.jpg (exactement ce que la fonction signaler() accepte) ;
//   • JPEG seulement, 2 Mo au plus ;
//   • seul un employé dépose, sous le jour de l'hôtel et une chambre qu'il a aujourd'hui ;
//   • personne ne remplace ni ne supprime une photo depuis le navigateur.
// Le seau étant privé, une photo s'affiche par un « lien signé » : une adresse temporaire (1 heure) que le serveur
// fabrique seulement pour qui a le droit de la voir. Ce lien ne doit jamais finir dans l'adresse de la page,
// le stockage du navigateur ou les journaux.
import { uuid as nouvelUuid } from './uuid'
import { avecLimite, DELAI_APPEL_MS, MESSAGE_RESEAU, refusOuSession, type Resultat } from './actions'
import { supabase } from './supabase'

const SEAU = 'signalements'
/** Limite du seau (2 Mo). */
export const TAILLE_MAX = 2 * 1024 * 1024
const DUREE_LIEN_S = 3600 // 1 heure
const MARGE_LIEN_MS = 5 * 60_000 // un lien est renouvelé 5 minutes avant d'expirer
/**
 * Délai maximum du dépôt d'une photo (ms). Plus long que celui des autres appels (15 s) : une photo réduite
 * pèse jusqu'à 2 Mo, ce qui peut prendre du temps sur le Wi-Fi d'un étage. Au-delà : « Pas de connexion ».
 * Le stockage de supabase-js n'accepte pas de signal d'arrêt au dépôt : l'écran cesse d'attendre, la requête
 * peut finir en arrière-plan (au pire une photo sans signalement, sans conséquence).
 */
export const DELAI_PHOTO_MS = 60_000

export const MESSAGE_ILLISIBLE = 'Cette photo ne peut pas être lue. Réessayez avec l’appareil photo.'
const MESSAGE_TROP_LOURDE = 'Photo trop lourde (2 Mo au plus).'
const MESSAGE_FORMAT = 'Ce format de photo n’est pas accepté.'
const MESSAGE_ECHEC = 'La photo n’a pas pu être envoyée. Réessayez.'

// ───────── Règles simples (essayées dans tests/unite/photo.test.ts) ─────────

/** Taille de la photo réduite : le grand côté passe à `max` px au plus, les proportions sont gardées. */
export function dimensionsCible(largeur: number, hauteur: number, max = 1600): { largeur: number; hauteur: number } {
  const echelle = Math.min(1, max / Math.max(largeur, hauteur))
  return {
    largeur: Math.max(1, Math.round(largeur * echelle)),
    hauteur: Math.max(1, Math.round(hauteur * echelle)),
  }
}

const JOUR = /^\d{4}-\d{2}-\d{2}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Nom du fichier dans le seau : AAAA-MM-JJ/<chambre>/<uuid>.jpg. Lève une erreur si le jour ou la chambre sont mal formés. */
export function cheminPhoto(jour: string, chambreId: string, uuid: string = nouvelUuid()): string {
  if (!JOUR.test(jour) || !UUID.test(chambreId) || !UUID.test(uuid)) throw new Error('Chemin de photo invalide.')
  return `${jour}/${chambreId}/${uuid}.jpg`
}

/** Même contrôle que le serveur (signaler et règle de dépôt) : ce jour, cette chambre, un nom en uuid, .jpg. */
export function cheminValide(chemin: string, jour: string, chambreId: string): boolean {
  const morceaux = chemin.split('/')
  if (morceaux.length !== 3) return false
  const [j, c, fichier] = morceaux
  return j === jour && c === chambreId && /^[0-9a-f-]{36}\.jpg$/.test(fichier)
}

/** Bouton « Envoyer » de la feuille de signalement : au moins un motif coché OU une photo jointe. */
export const peutEnvoyerSignalement = (nbMotifs: number, aPhoto: boolean) => nbMotifs > 0 || aPhoto

export type ErreurStockage = 'reseau' | 'trop_lourde' | 'format' | 'droit' | 'autre'

/** Classe une erreur du stockage (objet erreur de supabase-js, ou exception levée). */
export function traduireErreurStockage(erreur: unknown): ErreurStockage {
  if (erreur instanceof TypeError) return 'reseau' // « Failed to fetch » (Chrome), « Load failed » (Safari)
  const e = (erreur ?? {}) as { name?: string; message?: string; status?: number; statusCode?: string }
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'reseau' // délai dépassé (avecLimite)
  const code = String(e.statusCode ?? e.status ?? '')
  if (e.name === 'StorageUnknownError') return 'reseau' // la requête n'a pas eu de réponse
  if (!code && /fetch|network|load failed/i.test(e.message ?? '')) return 'reseau'
  if (code === '413') return 'trop_lourde'
  if (code === '415') return 'format'
  if (code === '401' || code === '403' || /row-level security/i.test(e.message ?? '')) return 'droit'
  return 'autre'
}

/**
 * Cache des liens signés : une photo affichée plusieurs fois (liste, puis agrandie) n'est signée qu'une fois,
 * tant que son lien vaut encore plus de 5 minutes. Un échec n'est pas gardé : la demande suivante réessaie.
 * `signer` rend le lien ou null ; `maintenant` est remplaçable pour les essais.
 */
export function creerCacheLiens(
  signer: (cle: string) => Promise<string | null>,
  maintenant: () => number = Date.now,
): (cle: string) => Promise<string | null> {
  const cache = new Map<string, { lien: Promise<string | null>; expire: number }>()
  return async (cle) => {
    const t = maintenant()
    const deja = cache.get(cle)
    if (deja && deja.expire > t) return deja.lien
    const entree = { lien: signer(cle).catch(() => null), expire: t + DUREE_LIEN_S * 1000 - MARGE_LIEN_MS }
    cache.set(cle, entree)
    const lien = await entree.lien
    if (lien === null && cache.get(cle) === entree) cache.delete(cle)
    return lien
  }
}

// ───────── Réduire (navigateur seulement) ─────────

/** Ouvre l'image en respectant son orientation (photo prise en portrait sur téléphone). */
async function decoder(fichier: Blob): Promise<{ source: CanvasImageSource; largeur: number; hauteur: number; liberer(): void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(fichier, { imageOrientation: 'from-image' })
      return { source: b, largeur: b.width, hauteur: b.height, liberer: () => b.close() }
    } catch {
      // Format que createImageBitmap ne lit pas : on essaie avec une balise <img>.
    }
  }
  const adresse = URL.createObjectURL(fichier)
  try {
    const img = new Image()
    img.src = adresse
    await img.decode() // les navigateurs récents appliquent l'orientation EXIF aux <img>
    return { source: img, largeur: img.naturalWidth, hauteur: img.naturalHeight, liberer: () => URL.revokeObjectURL(adresse) }
  } catch {
    URL.revokeObjectURL(adresse)
    throw new Error(MESSAGE_ILLISIBLE) // par exemple une photo HEIC (iPhone) dans un navigateur qui ne la lit pas
  }
}

function encoder(source: CanvasImageSource, largeur: number, hauteur: number, qualite: number): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = largeur
  canvas.height = hauteur
  const ctx = canvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error(MESSAGE_ILLISIBLE))
  ctx.fillStyle = '#fff' // une image transparente (PNG) aurait sinon un fond noir en JPEG
  ctx.fillRect(0, 0, largeur, hauteur)
  ctx.drawImage(source, 0, 0, largeur, hauteur)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(MESSAGE_ILLISIBLE))), 'image/jpeg', qualite),
  )
}

/**
 * Réduit une photo avant l'envoi : grand côté 1600 px au plus, JPEG qualité 0,8, quel que soit le format d'origine.
 * Encore plus de 2 Mo ? On réessaie en qualité 0,6, puis à 1280 px. Lève une erreur au message français affichable.
 */
export async function reduire(fichier: File): Promise<Blob> {
  const image = await decoder(fichier)
  try {
    for (const [max, qualite] of [[1600, 0.8], [1600, 0.6], [1280, 0.6]] as const) {
      const { largeur, hauteur } = dimensionsCible(image.largeur, image.hauteur, max)
      const blob = await encoder(image.source, largeur, hauteur, qualite)
      if (blob.size <= TAILLE_MAX) return blob
    }
    throw new Error(MESSAGE_TROP_LOURDE)
  } finally {
    image.liberer()
  }
}

// ───────── Déposer et afficher ─────────

/**
 * Dépose la photo réduite. `jour` : le jour de l'hôtel donné par le serveur (aujourdHui()), jamais l'horloge du téléphone.
 * Renvoie le chemin à passer à signaler(). Même forme de résultat que les actions (actions.ts).
 */
export async function deposer(blob: Blob, chambreId: string, jour: string): Promise<Resultat<string>> {
  let chemin: string
  try {
    chemin = cheminPhoto(jour, chambreId)
  } catch {
    return { ok: false, raison: 'refuse', message: MESSAGE_ECHEC }
  }
  // supabase-js prend le type du Blob lui-même : il doit être image/jpeg.
  const corps = blob.type === 'image/jpeg' ? blob : new Blob([blob], { type: 'image/jpeg' })
  let erreur: unknown
  try {
    // upsert: false : un nom déjà pris n'est jamais remplacé (le serveur le refuse de toute façon).
    const r = await avecLimite(
      supabase.storage.from(SEAU).upload(chemin, corps, { contentType: 'image/jpeg', upsert: false }),
      DELAI_PHOTO_MS,
    )
    if (!r.error) return { ok: true, donnees: chemin }
    erreur = r.error
  } catch (e) {
    erreur = e
  }
  switch (traduireErreurStockage(erreur)) {
    case 'reseau':
      return { ok: false, raison: 'reseau', message: MESSAGE_RESEAU }
    case 'trop_lourde':
      return { ok: false, raison: 'refuse', message: MESSAGE_TROP_LOURDE }
    case 'format':
      return { ok: false, raison: 'refuse', message: MESSAGE_FORMAT }
    case 'droit':
      return refusOuSession() // session perdue → déconnexion ; sinon « pas le droit »
    default:
      return { ok: false, raison: 'refuse', message: MESSAGE_ECHEC }
  }
}

async function signer(cle: string): Promise<string | null> {
  const chemin = cle.slice(cle.indexOf(':') + 1)
  // Pas de réponse dans le délai : avecLimite lève une erreur, que le cache traduit en null (« photo indisponible »).
  const r = await avecLimite(supabase.storage.from(SEAU).createSignedUrl(chemin, DUREE_LIEN_S), DELAI_APPEL_MS)
  return r.error ? null : r.data.signedUrl
}

const liens = creerCacheLiens(signer)

/**
 * Lien signé (1 heure) pour afficher une photo, ou null (pas le droit, photo absente, pas de réseau).
 * Gardé en mémoire seulement, par compte connecté : une autre personne sur le même appareil ne reprend pas ces liens.
 */
export async function lienPhoto(chemin: string): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  const compte = data.session?.user.id
  if (!compte) return null
  return liens(`${compte}:${chemin}`)
}
