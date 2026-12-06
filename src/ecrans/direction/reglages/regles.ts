// Règles de l'onglet « Réglages » de la direction, sans React ni réseau : elles se testent seules
// (tests/unite/serie.test.ts et tests/unite/reglages.test.ts).
import type { Resultat, Role } from '@/lib/actions'
import { nomEtage } from '@/lib/etages'
import { pluriel } from '@/lib/texte'


// ───────── Ajouter des chambres (série) ─────────

/** Les champs du formulaire « Ajouter des chambres », tels que tapés. `type` : nom du type choisi, null s'il n'en existe aucun. */
export interface ChampsSerie {
  nombre: string
  premier: string
  etage: string
  type: string | null
}

/** Ce qui sera envoyé à `creer_chambres`. */
export interface DemandeSerie {
  nombre: number
  premier: number
  etage: number | null
}

export interface AnalyseSerie {
  /** La phrase affichée sous les champs (aperçu, aide ou erreur). */
  texte: string
  /** null : rien à envoyer (saisie incomplète, fausse, ou toutes les chambres existent) → bouton désactivé. */
  demande: DemandeSerie | null
}

export const AIDE_SERIE = 'Indiquez combien de chambres et le premier numéro (ou l’étage : au 5e, on commence à 501).'

/**
 * Lit un champ numérique. '' → null (champ vide).
 * Seulement des chiffres (et un signe « - » pour l'étage) : « 2.5 », « six » ou « A1 » sont refusés (NaN).
 * Number('0104') = 104 : les zéros devant disparaissent, comme sur le serveur (qui crée « 104 »).
 */
function lireEntier(texte: string, negatifPermis = false): number | null {
  const t = texte.trim()
  if (t === '') return null
  const forme = negatifPermis ? /^-?\d+$/ : /^\d+$/
  return forme.test(t) ? Number(t) : NaN
}

/**
 * Analyse le formulaire « Ajouter des chambres » : la phrase à afficher et, si tout va bien, la demande à envoyer.
 * Les limites sont celles du serveur (`creer_chambres`) et ses messages sont repris mot pour mot.
 * `numerosExistants` : numéros des chambres ACTIVES. Une chambre retirée n'en fait pas partie : le serveur la réactive
 * et la compte comme créée. Les numéros sont comparés tels quels (« 0104 » ≠ « 104 »).
 */
export function analyserSerie(champs: ChampsSerie, numerosExistants: Iterable<string>): AnalyseSerie {
  const refus = (texte: string): AnalyseSerie => ({ texte, demande: null })
  const nombre = lireEntier(champs.nombre)
  const premierTape = lireEntier(champs.premier)
  const etage = lireEntier(champs.etage, true)

  if (Number.isNaN(nombre)) return refus('Combien de chambres : écrivez seulement des chiffres.')
  if (Number.isNaN(premierTape)) return refus('Premier numéro : écrivez seulement des chiffres.')
  if (Number.isNaN(etage)) return refus('Étage : écrivez seulement des chiffres.')
  if (nombre === null || (premierTape === null && etage === null)) return refus(AIDE_SERIE)
  if (nombre < 1 || nombre > 200) return refus('Entre 1 et 200 chambres à la fois.')
  if (etage !== null && (etage < -5 || etage > 200)) return refus('L’étage va de -5 à 200.')
  // Étage seul : au 5e, on commence à 501.
  const premier = premierTape ?? (etage as number) * 100 + 1
  if (premier < 1) return refus('Le premier numéro doit être au moins 1.')
  if (premier + nombre - 1 > 9999) return refus('Le dernier numéro ne peut pas dépasser 9999.')
  if (champs.type === null) return refus('Ajoutez d’abord un type de chambre (plus bas).')

  const existants = new Set(numerosExistants)
  const numeros = Array.from({ length: nombre }, (_, i) => String(premier + i))
  const neufs = numeros.filter((n) => !existants.has(n))
  if (neufs.length === 0) return refus('Ces chambres existent déjà.')

  const deja = numeros.length - neufs.length
  const premierNeuf = neufs[0]
  const dernierNeuf = neufs[neufs.length - 1]
  // Numéros qui se suivent : « 6 chambres : 501 à 506 » (maquette). Avec un trou (101 à 105 sans 103), dire « 101 à 105 »
  // ferait croire à 5 chambres : on écrit « 4 chambres entre 101 et 105 ».
  const suivis = Number(dernierNeuf) - Number(premierNeuf) + 1 === neufs.length
  const chambres = pluriel(neufs.length, 'chambre', 'chambres')
  const plage =
    neufs.length === 1
      ? `${chambres} : ${premierNeuf}`
      : suivis
        ? `${chambres} : ${premierNeuf} à ${dernierNeuf}`
        : `${chambres} entre ${premierNeuf} et ${dernierNeuf}`
  const texteEtage = etage !== null ? `, ${nomEtage(etage).toLowerCase()}` : ''
  const texteDeja = deja
    ? ` ${pluriel(deja, 'numéro existe déjà et sera ignoré', 'numéros existent déjà et seront ignorés')}.`
    : ''
  return {
    texte: `Cela créera ${plage}, type ${champs.type}${texteEtage}.${texteDeja}`,
    demande: { nombre, premier, etage },
  }
}

/** La phrase d'aperçu seule (voir analyserSerie). */
export const apercuSerie = (champs: ChampsSerie, numerosExistants: Iterable<string>): string =>
  analyserSerie(champs, numerosExistants).texte

/** Message après `creer_chambres`, avec le nombre renvoyé par le serveur. */
export function texteChambresCreees(n: number): string {
  if (n === 0) return 'Aucune chambre créée : ces numéros existent déjà.'
  if (n === 1) return '1 chambre créée. Elle apparaît dans « Préparer la journée ».'
  return `${n} chambres créées. Elles apparaissent dans « Préparer la journée ».`
}

// ───────── Chambres et types ─────────

/** « 1 chambre », « 12 chambres ». */
export const texteNombreChambres = (n: number) => pluriel(n, 'chambre', 'chambres')

/** Nombre de chambres ACTIVES par type (clé : id du type). Un type sans chambre active n'a pas de clé. */
export function compterParType(chambres: { type_id: string | null; active: boolean }[]): Map<string, number> {
  const n = new Map<string, number>()
  for (const c of chambres) if (c.active && c.type_id) n.set(c.type_id, (n.get(c.type_id) ?? 0) + 1)
  return n
}

/** Nom d'un nouveau type : mêmes limites que le serveur (après retrait des espaces autour). null si correct.
 *  Le doublon (« double » contre « Double ») est laissé au serveur, qui seul connaît tous les types. */
export function validerNomType(nom: string): string | null {
  const t = nom.trim()
  if (t === '') return 'Donnez un nom au type.'
  if ([...t].length > 40) return 'Le nom du type fait 40 caractères au plus.'
  return null
}

// ───────── Personnes et codes ─────────

/** Prénom tel qu'il sera envoyé : sans espaces autour, un seul espace entre deux mots. */
export const nettoyerPrenom = (prenom: string) => prenom.trim().replace(/\s+/g, ' ')

/** null si le prénom (une fois nettoyé) convient. */
export function validerPrenom(prenom: string): string | null {
  const p = nettoyerPrenom(prenom)
  if (p === '') return 'Indiquez un prénom.'
  if ([...p].length > 40) return 'Le prénom fait 40 caractères au plus.'
  return null
}

export const MESSAGE_CODE_FAIBLE = 'Ce code est trop simple. Évitez 123456 ou 000000.'

/**
 * null si le code peut être envoyé. Même règle que le serveur (codeEvident) : six chiffres identiques, ou une suite
 * qui monte ou descend d'un à chaque chiffre. On prévient avant l'envoi ; le serveur refuse de toute façon.
 */
export function validerCode(code: string): string | null {
  if (!/^[0-9]{6}$/.test(code)) return 'Le code doit faire 6 chiffres.'
  const c = [...code].map(Number)
  const ecarts = c.slice(1).map((x, i) => x - c[i])
  if ([0, 1, -1].some((e) => ecarts.every((x) => x === e))) return MESSAGE_CODE_FAIBLE
  return null
}

/**
 * Son propre code, tapé deux fois (on ne le montre jamais : la personne le connaît puisqu'elle l'a tapé).
 * null si on peut l'envoyer. D'abord la règle de validerCode sur la première saisie, puis l'égalité des deux.
 */
export function deuxSaisiesValides(code: string, confirmation: string): string | null {
  return validerCode(code) ?? (code === confirmation ? null : 'Les deux codes ne sont pas identiques.')
}

/** « 4 8 2 9 1 7 » : plus facile à lire et à recopier. */
export const codeLisible = (code: string) => [...code].join(' ')

const ROLES: Record<Role, string> = { employe: 'Employé', controleuse: 'Contrôleuse', direction: 'Direction' }
export const libelleRole = (role: Role) => ROLES[role]

export interface PersonneReglages {
  id: string
  prenom: string
  role: Role
  active: boolean
}

const ORDRE_ROLES: Role[] = ['employe', 'controleuse', 'direction']

/** Employés, puis contrôleuses, puis direction ; dans chaque rôle, par prénom. Renvoie une nouvelle liste. */
export function trierPersonnes<T extends PersonneReglages>(personnes: T[]): T[] {
  return [...personnes].sort(
    (a, b) => ORDRE_ROLES.indexOf(a.role) - ORDRE_ROLES.indexOf(b.role) || a.prenom.localeCompare(b.prenom, 'fr'),
  )
}

const MESSAGES_CODES: Record<string, string> = {
  code_faible: MESSAGE_CODE_FAIBLE,
  code_pris: 'Ce code est déjà utilisé par quelqu’un d’autre.',
  soi_meme: 'Vous ne pouvez pas désactiver votre propre compte.',
}

/** Message d'un refus de la fonction `personnes` pour cet écran (les autres sont déjà traduits par actions.ts). */
export function messagePersonnes(r: Extract<Resultat<unknown>, { ok: false }>): string {
  return (r.code && MESSAGES_CODES[r.code]) || r.message
}

/**
 * Message d'un échec quand la direction change SON propre code. Sans réponse (réseau) ou sur une erreur du serveur,
 * le code a pu changer quand même : on propose d'essayer le nouveau. Un refus net (code pris, trop simple) n'a rien changé.
 */
export function messagePropreCode(r: Extract<Resultat<unknown>, { ok: false }>): string {
  const message = messagePersonnes(r)
  if (r.raison === 'reseau' || (r.raison === 'refuse' && !r.code)) {
    return `${message} Si le message persiste, essayez de vous connecter avec le nouveau code.`
  }
  return message
}
