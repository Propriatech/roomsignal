// Outils d'essai partagés : base d'essai dans le nuage.
// Ce fichier tient la clé de service : il ne doit JAMAIS être importé depuis src/.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { jourDans } from '../src/lib/jour'
import type { Database } from '../src/lib/types'
import { empreinte } from '../supabase/functions/_shared/outils'
import {
  chargerEnvEssais,
  MESSAGE_PROJET,
  NOM_HOTEL_ESSAIS,
  projetEssaiConfirme,
  verifierBaseEffacable,
} from '../scripts/garde-essais.mjs'

// Les clés du projet d'essai vivent hors de Git : ROOMSIGNAL_ENV, sinon ./.env.essais,
// sinon le chemin écrit dans ./.roomsignal-local (voir scripts/garde-essais.mjs).
const fichierEnv = chargerEnvEssais()

function variable(nom: string): string {
  const valeur = process.env[nom]
  if (!valeur) throw new Error(`Variable ${nom} absente (fichier lu : ${fichierEnv} ; voir ROOMSIGNAL_ENV dans le README)`)
  return valeur
}

/**
 * Seul projet sur lequel les essais ont le droit d'écrire et de tout effacer : ESSAIS_PROJECT_REF,
 * rangé dans le fichier de réglages des essais (jamais dans le dépôt). Doit valoir SUPABASE_PROJECT_REF et figurer dans SUPABASE_URL.
 */
export const PROJET_ESSAI = process.env.ESSAIS_PROJECT_REF ?? ''

const URL_SUPABASE = variable('SUPABASE_URL')
const CLE_ANON = variable('SUPABASE_ANON_KEY')
const CLE_SERVICE = variable('SUPABASE_SERVICE_ROLE_KEY')

export type Client = SupabaseClient<Database>
export type Prenom = 'Ana' | 'Marta' | 'Elena' | 'Sofia' | 'Direction'
export type Numero = '101' | '102' | '103' | '201' | '202' | 'A1'
export type NomType = 'Simple' | 'Double' | 'Famille' | 'Suite' | 'Appartement'

/** Jeu d'essai recréé par remettreAZero(). */
export interface Jeu {
  /** Jour de l'hôtel (AAAA-MM-JJ, fuseau Europe/Zurich). */
  jour: string
  /** Identifiant de chaque personne, par prénom. */
  personnes: Record<Prenom, string>
  /** Identifiant de chaque chambre, par numéro. */
  chambres: Record<Numero, string>
  /** Ménages du jour, par numéro de chambre (101 et 102 pour Ana, 201 pour Marta). */
  menages: Record<'101' | '102' | '201', string>
  /** Identifiant de chaque type de chambre, par nom. */
  types: Record<NomType, string>
}

const sansSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }

/** Client à clé de service : passe outre les règles. Réservé aux essais. */
export const admin: Client = createClient<Database>(URL_SUPABASE, CLE_SERVICE, sansSession)

/** Client sans session (navigateur non connecté). */
export function anonyme(): Client {
  return createClient<Database>(URL_SUPABASE, CLE_ANON, sansSession)
}

export const FUSEAU = 'Europe/Zurich'
export const DOMAINE_COMPTES = '@roomsignal.invalid'

const PERSONNES: { prenom: Prenom; role: 'employe' | 'controleuse' | 'direction' }[] = [
  { prenom: 'Ana', role: 'employe' },
  { prenom: 'Marta', role: 'employe' },
  { prenom: 'Elena', role: 'employe' },
  { prenom: 'Sofia', role: 'controleuse' },
  { prenom: 'Direction', role: 'direction' },
]

const CHAMBRES: { numero: Numero; etage: number | null; type: NomType }[] = [
  { numero: '101', etage: 1, type: 'Simple' },
  { numero: '102', etage: 1, type: 'Double' },
  { numero: '103', etage: 1, type: 'Double' },
  { numero: '201', etage: 2, type: 'Famille' },
  { numero: '202', etage: 2, type: 'Suite' },
  { numero: 'A1', etage: null, type: 'Appartement' },
]

const TYPES: NomType[] = ['Simple', 'Double', 'Famille', 'Suite', 'Appartement']

// Tables à vider, par vagues qui respectent les clés étrangères (une vague se vide en parallèle),
// avec une colonne jamais nulle pour filtrer (PostgREST refuse un delete sans filtre).
const VAGUES: [string, string][][] = [
  [['notifications_lues', 'notification_id'], ['signalements', 'id'], ['preparation', 'jour'],
   ['menages', 'id'], ['journees', 'jour'], ['activite', 'id'], ['tentatives_connexion', 'id']],
  [['notifications', 'id']],
  [['personnes', 'id'], ['chambres', 'id']],
  [['types_chambre', 'id'], ['reglages', 'id']],
]

function verifier<T>(r: { data: T; error: unknown }, quoi: string): NonNullable<T> {
  if (r.error) throw new Error(`${quoi} : ${JSON.stringify(r.error)}`)
  if (r.data === null || r.data === undefined) throw new Error(`${quoi} : aucune donnée`)
  return r.data as NonNullable<T>
}

/** Tous les comptes Auth d'essai (domaine @roomsignal.invalid). */
async function comptesEssai(): Promise<{ id: string; email: string }[]> {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers : ${error.message}`)
  return data.users
    .filter((u) => u.email?.endsWith(DOMAINE_COMPTES))
    .map((u) => ({ id: u.id, email: u.email! }))
}

async function supprimerComptes(ids: string[]): Promise<void> {
  await Promise.all(
    ids.map(async (id) => {
      const r = await admin.auth.admin.deleteUser(id)
      if (r.error) throw new Error(`deleteUser : ${r.error.message}`)
    }),
  )
}

// Cache du module, gardé d'une remise à zéro à l'autre (un cache par fichier d'essai) :
// pour chaque prénom, l'id de la personne et l'id de son compte Auth ; les sessions ouvertes par en().
// Ainsi on ne recrée ni comptes ni sessions à chaque essai (limite Supabase sur verifyOtp).
let comptes = new Map<Prenom, { personne: string; compte: string }>()
let sessions = new Map<Prenom, { client: Client; expire: number }>()
let jeuCourant: Jeu | null = null

/** Oublie comptes et sessions : la prochaine remise à zéro recrée 5 comptes Auth neufs. */
export function oublierSessions(): void {
  comptes = new Map()
  sessions = new Map()
}

export interface OptionsRemise {
  /**
   * `gardes` (défaut) : garde les comptes Auth, les id des personnes et les sessions déjà ouvertes ;
   * un compte détruit ou remplacé par un essai (suppression, changement de code, désactivation…)
   * est repéré et recréé tout seul, avec une nouvelle session à la demande.
   * `neufs` : tout recréer (nouveaux id de personnes, nouveaux comptes, sessions oubliées).
   */
  comptes?: 'gardes' | 'neufs'
}

/**
 * Vide toutes les tables et recrée le jeu d'essai :
 * 5 personnes (avec compte Auth), 6 chambres, journée du jour envoyée,
 * 101 départ et 102 recouche pour Ana, 201 recouche pour Marta.
 */
export async function remettreAZero(options: OptionsRemise = {}): Promise<Jeu> {
  // Garde-fou : on n'efface jamais une autre base que celle d'essai.
  if (!projetEssaiConfirme()) throw new Error(`remettreAZero : ${MESSAGE_PROJET}`)
  // Second garde-fou : la base elle-même doit être vide ou porter un nom d'hôtel d'essai.
  await verifierBaseEffacable(admin)
  if (options.comptes === 'neufs') oublierSessions()
  jeuCourant = null

  // Comptes Auth : on garde ceux du cache encore intacts (même id, même adresse), on supprime tous les
  // autres comptes d'essai (créés ou remplacés par un essai). Leurs personnes.compte_id passent à null.
  const existants = await comptesEssai()
  const gardes = new Map<Prenom, { personne: string; compte: string }>()
  for (const [prenom, c] of comptes) {
    if (existants.some((u) => u.id === c.compte && u.email === `${c.personne}${DOMAINE_COMPTES}`)) gardes.set(prenom, c)
    else sessions.delete(prenom)
  }
  const idsGardes = new Set([...gardes.values()].map((c) => c.compte))
  await supprimerComptes(existants.filter((u) => !idsGardes.has(u.id)).map((u) => u.id))
  // Une session expirée (ou presque) sera rouverte par en().
  for (const [prenom, s] of sessions) if (s.expire < Date.now() + 120_000) sessions.delete(prenom)

  for (const vague of VAGUES) {
    await Promise.all(
      vague.map(async ([table, colonne]) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const r = await (admin.from(table as any) as any).delete().not(colonne, 'is', null)
        if (r.error) throw new Error(`vider ${table} : ${JSON.stringify(r.error)}`)
      }),
    )
  }

  const jour = jourDans(FUSEAU)

  verifier(
    await admin
      .from('reglages')
      .insert({
        id: true,
        nom_hotel: NOM_HOTEL_ESSAIS,
        fuseau: FUSEAU,
        motifs_signalement: ['Ampoule', 'Linge manquant', 'Fuite', 'Chauffage', 'Objet oublié', 'Minibar', 'Dégât'],
        commentaires_controle: ['Rien à signaler', 'Poussière', 'Salle de bain', 'Linge manquant', 'Vitres', 'Poubelles'],
      })
      .select('id'),
    'reglages',
  )

  const lignesTypes = verifier(
    await admin.from('types_chambre').insert(TYPES.map((nom) => ({ nom }))).select('id, nom'),
    'types_chambre',
  ) as { id: string; nom: NomType }[]
  const types = Object.fromEntries(lignesTypes.map((t) => [t.nom, t.id])) as Record<NomType, string>

  const lignesChambres = verifier(
    await admin
      .from('chambres')
      .insert(CHAMBRES.map((c) => ({ numero: c.numero, etage: c.etage, type_id: types[c.type] })))
      .select('id, numero'),
    'chambres',
  ) as { id: string; numero: Numero }[]
  const chambres = Object.fromEntries(lignesChambres.map((c) => [c.numero, c.id])) as Record<Numero, string>

  // Empreinte provisoire, unique (les essais de connexion posent un vrai code avec poserCode()).
  // Mêmes id de personnes qu'avant la remise à zéro, et même compte Auth quand il est intact.
  const lignesPersonnes = verifier(
    await admin
      .from('personnes')
      .insert(
        PERSONNES.map((p) => ({
          id: comptes.get(p.prenom)?.personne ?? crypto.randomUUID(),
          prenom: p.prenom,
          role: p.role,
          code_empreinte: `essai-${p.prenom}-${crypto.randomUUID()}`,
          compte_id: gardes.get(p.prenom)?.compte ?? null,
        })),
      )
      .select('id, prenom'),
    'personnes',
  ) as { id: string; prenom: Prenom }[]
  const personnes = Object.fromEntries(lignesPersonnes.map((p) => [p.prenom, p.id])) as Record<Prenom, string>

  // Un compte Auth technique (<id>@roomsignal.invalid) pour chaque personne qui n'en a plus.
  await Promise.all(
    lignesPersonnes
      .filter((p) => !gardes.has(p.prenom))
      .map(async (p) => {
        const r = await admin.auth.admin.createUser({ email: `${p.id}${DOMAINE_COMPTES}`, email_confirm: true })
        if (r.error || !r.data.user) throw new Error(`createUser ${p.prenom} : ${r.error?.message}`)
        verifier(
          await admin.from('personnes').update({ compte_id: r.data.user.id }).eq('id', p.id).select('id'),
          `compte de ${p.prenom}`,
        )
        gardes.set(p.prenom, { personne: p.id, compte: r.data.user.id })
      }),
  )
  comptes = gardes

  verifier(await admin.from('journees').insert({ jour, envoyee_a: new Date().toISOString() }).select('jour'), 'journees')

  const lignesMenages = verifier(
    await admin
      .from('menages')
      .insert([
        { jour, chambre_id: chambres['101'], type: 'depart', personne_id: personnes.Ana, priorite: 1 },
        { jour, chambre_id: chambres['102'], type: 'recouche', personne_id: personnes.Ana, priorite: 2 },
        { jour, chambre_id: chambres['201'], type: 'recouche', personne_id: personnes.Marta, priorite: 1 },
      ])
      .select('id, chambre_id'),
    'menages',
  ) as { id: string; chambre_id: string }[]
  const numeroDe = (id: string) => lignesChambres.find((c) => c.id === id)!.numero
  const menages = Object.fromEntries(lignesMenages.map((m) => [numeroDe(m.chambre_id), m.id])) as Jeu['menages']

  jeuCourant = { jour, personnes, chambres, menages, types }
  return jeuCourant
}

/**
 * Client connecté comme cette personne, avec une vraie session Supabase Auth
 * (lien magique fabriqué par la clé de service, sans passer par la fonction `connexion`).
 * Les règles de la base s'appliquent donc pour de vrai.
 */
export async function en(prenom: Prenom): Promise<Client> {
  const dejaOuverte = sessions.get(prenom)
  if (dejaOuverte) return dejaOuverte.client
  if (!jeuCourant) throw new Error('Appeler remettreAZero() avant en()')

  const email = `${jeuCourant.personnes[prenom]}${DOMAINE_COMPTES}`
  const lien = await admin.auth.admin.generateLink({ type: 'magiclink', email })
  if (lien.error) throw new Error(`generateLink ${prenom} : ${lien.error.message}`)

  const client = anonyme()
  const ouverture = await client.auth.verifyOtp({ token_hash: lien.data.properties.hashed_token, type: 'magiclink' })
  if (ouverture.error || !ouverture.data.session) throw new Error(`verifyOtp ${prenom} : ${ouverture.error?.message}`)

  sessions.set(prenom, { client, expire: (ouverture.data.session.expires_at ?? 0) * 1000 })
  return client
}

// ---------------------------------------------------------------------------------------------
// Fonctions Edge (tâche 3)

/** Réponse d'une fonction Edge : statut HTTP et corps JSON. */
export interface Appel {
  statut: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  corps: any
}

/**
 * Appelle une fonction Edge en HTTPS, comme `functions.invoke` de supabase-js :
 * clé anon dans `apikey`, et dans `Authorization` le jeton de session du client s'il en a une, sinon la clé anon.
 */
export async function appeler(fonction: 'connexion' | 'personnes', corps: unknown, client?: Client): Promise<Appel> {
  let jeton = CLE_ANON
  if (client) {
    const { data } = await client.auth.getSession()
    if (!data.session) throw new Error('appeler : ce client n’a pas de session')
    jeton = data.session.access_token
  }
  const r = await fetch(`${URL_SUPABASE}/functions/v1/${fonction}`, {
    method: 'POST',
    headers: { apikey: CLE_ANON, Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  })
  const texte = await r.text()
  let json: unknown = texte
  try {
    json = JSON.parse(texte)
  } catch {
    /* corps non JSON : laissé en texte pour le message d'échec */
  }
  return { statut: r.status, corps: json }
}

/** Donne à cette personne un code connu (empreinte HMAC calculée avec CODE_SECRET, comme la fonction). */
export async function poserCode(personneId: string, code: string): Promise<void> {
  const r = await admin
    .from('personnes')
    .update({ code_empreinte: await empreinte(code, variable('CODE_SECRET')) })
    .eq('id', personneId)
    .select('id')
  if (r.error || r.data?.length !== 1) throw new Error(`poserCode : ${JSON.stringify(r.error)}`)
}

/** Ouvre une session sur un client anonyme neuf avec le token_hash renvoyé par `connexion`. */
export async function ouvrirSession(tokenHash: string): Promise<Client> {
  const client = anonyme()
  const r = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' })
  if (r.error || !r.data.session) throw new Error(`verifyOtp : ${r.error?.message}`)
  return client
}

/** Requête préalable du navigateur (OPTIONS) vers une fonction Edge, depuis une autre origine. */
export async function preflight(fonction: 'connexion' | 'personnes'): Promise<{ statut: number; entetes: Headers }> {
  const r = await fetch(`${URL_SUPABASE}/functions/v1/${fonction}`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://site.exemple',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'authorization, x-client-info, apikey, content-type',
    },
  })
  await r.arrayBuffer()
  return { statut: r.status, entetes: r.headers }
}
