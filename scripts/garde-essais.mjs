// Garde-fous communs aux essais (tests/outils.ts) et aux scripts de démonstration (scripts/semer-*.mjs),
// qui EFFACENT la base qu'ils visent.
//
// 1. Fichier de réglages (clés du projet d'essai), dans cet ordre :
//    a. la variable ROOMSIGNAL_ENV (chemin absolu d'un fichier .env) ;
//    b. sinon ./.env.essais à la racine du dépôt (ignoré par Git) ;
//    c. sinon le chemin écrit dans ./.roomsignal-local (fichier local facultatif, ignoré par Git).
// 2. Projet visé : ESSAIS_PROJECT_REF doit être renseigné, égal à SUPABASE_PROJECT_REF et présent dans SUPABASE_URL.
// 3. Contenu de la base : on n'efface qu'une base sans personne, ou dont reglages.nom_hotel vaut l'un des
//    noms posés par les essais ou la démonstration. Une installation d'hôtel n'a pas ces noms.
//    Ce garde-fou SUPPOSE qu'aucun écran de l'application ne permet de saisir reglages.nom_hotel : si un jour
//    la direction peut nommer son hôtel, elle pourrait écrire « Hôtel d’essai » ; il faudrait alors un autre repère.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const RACINE = fileURLToPath(new URL('..', import.meta.url))
export const NOM_HOTEL_ESSAIS = 'Hôtel d’essai'
export const NOM_HOTEL_DEMO = 'Hôtel de démonstration'
const NOMS_EFFACABLES = [NOM_HOTEL_ESSAIS, NOM_HOTEL_DEMO]

/** Fichier de réglages introuvable : message commun aux essais et aux deux scripts de démonstration (aucun chemin affiché). */
export const MESSAGE_ENV_ABSENT =
  'Refusé : fichier de réglages des essais introuvable. Indiquez-le de l’une de ces trois façons : ' +
  'la variable ROOMSIGNAL_ENV (chemin du fichier), un fichier ./.env.essais à la racine du dépôt, ' +
  'ou son chemin écrit dans ./.roomsignal-local. Voir le README.'

export const MESSAGE_LOCAL_INTROUVABLE =
  'Refusé : le fichier de réglages indiqué dans ./.roomsignal-local n’existe pas. ' +
  'Corrigez ce chemin, ou utilisez ROOMSIGNAL_ENV ou ./.env.essais. Voir le README.'

/** Chemin du fichier de réglages des essais (il peut ne pas exister). */
export function fichierEnvEssais({ env = process.env, racine = RACINE, existe = existsSync, lire = readFileSync } = {}) {
  if (env.ROOMSIGNAL_ENV) return env.ROOMSIGNAL_ENV
  const defaut = join(racine, '.env.essais')
  if (existe(defaut)) return defaut
  const local = join(racine, '.roomsignal-local')
  if (existe(local)) {
    const chemin = String(lire(local, 'utf8')).split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'))
    if (chemin) return chemin
  }
  return defaut
}

/**
 * Comme fichierEnvEssais, mais le fichier doit exister : sinon une erreur au message clair (MESSAGE_ENV_ABSENT,
 * ou MESSAGE_LOCAL_INTROUVABLE si ./.roomsignal-local désigne un fichier absent).
 */
export function resoudreEnvEssais({ env = process.env, racine = RACINE, existe = existsSync, lire = readFileSync } = {}) {
  const fichier = fichierEnvEssais({ env, racine, existe, lire })
  if (existe(fichier)) return fichier
  const viaLocal = !env.ROOMSIGNAL_ENV && fichier !== join(racine, '.env.essais')
  throw new Error(viaLocal ? MESSAGE_LOCAL_INTROUVABLE : MESSAGE_ENV_ABSENT)
}

/** Charge le fichier de réglages des essais ; renvoie son chemin. Lève une erreur claire s'il est introuvable. */
export function chargerEnvEssais() {
  const fichier = resoudreEnvEssais()
  process.loadEnvFile(fichier)
  return fichier
}

/** Vrai si les variables désignent bien le projet d'essai déclaré. */
export function projetEssaiConfirme(env = process.env) {
  const essai = env.ESSAIS_PROJECT_REF
  return Boolean(essai && env.SUPABASE_PROJECT_REF === essai && env.SUPABASE_URL?.includes(essai))
}

/**
 * Décision pure : peut-on effacer cette base ?
 * @param {{ nbPersonnes: number, nomHotel: string | null | undefined }} etat
 * @returns {{ effacable: boolean, raison: string }}
 */
export function decisionEffacement({ nbPersonnes, nomHotel }) {
  if (nbPersonnes === 0) return { effacable: true, raison: 'base sans personne' }
  if (nomHotel && NOMS_EFFACABLES.includes(nomHotel)) return { effacable: true, raison: `base « ${nomHotel} »` }
  return {
    effacable: false,
    raison:
      `la base contient ${nbPersonnes} personne(s) et reglages.nom_hotel vaut ${nomHotel ? `« ${nomHotel} »` : 'rien'} ` +
      `(attendu : « ${NOM_HOTEL_ESSAIS} » ou « ${NOM_HOTEL_DEMO} »). Ce n'est pas une base d'essai : rien n'a été effacé.`,
  }
}

/** Lit l'état de la base (clé de service) et lève une erreur si elle ne doit pas être effacée. */
export async function verifierBaseEffacable(admin) {
  const p = await admin.from('personnes').select('id', { count: 'exact', head: true })
  if (p.error) throw new Error(`Garde-fou : lecture de personnes impossible (${p.error.message}).`)
  // Un compte absent n'est jamais « 0 personne » : on ne sait pas, donc on n'efface pas.
  if (typeof p.count !== 'number') throw new Error('Garde-fou : nombre de personnes inconnu, rien n’a été effacé.')
  const r = await admin.from('reglages').select('nom_hotel').limit(1)
  if (r.error) throw new Error(`Garde-fou : lecture de reglages impossible (${r.error.message}).`)
  const decision = decisionEffacement({ nbPersonnes: p.count, nomHotel: r.data?.[0]?.nom_hotel ?? null })
  if (!decision.effacable) throw new Error(`Refusé : ${decision.raison}`)
  return decision
}

export const MESSAGE_PROJET =
  "Refusé : ce n'est pas le projet d'essai déclaré (ESSAIS_PROJECT_REF doit être renseigné, égal à SUPABASE_PROJECT_REF " +
  'et présent dans SUPABASE_URL). Réglages lus dans ROOMSIGNAL_ENV, sinon ./.env.essais, sinon le chemin de ./.roomsignal-local.'
