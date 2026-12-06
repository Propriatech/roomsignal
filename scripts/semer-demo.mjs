// Données de démonstration, pour essayer les écrans avec de vrais codes.
// Lancer depuis la racine du dépôt : npm run demo:semer
//
// ATTENTION : vide toute la base visée (tables et comptes de connexion @roomsignal.invalid).
// Garde-fous (scripts/garde-essais.mjs) : projet d'essai déclaré, et base vide ou nommée « Hôtel d’essai » /
// « Hôtel de démonstration ». N'affiche jamais une clé ni un code : les codes générés sont écrits dans le
// fichier de réglages des essais (DEMO_CODE_DIRECTION, DEMO_CODE_SOFIA, DEMO_CODE_ANA, …).
import { createClient } from '@supabase/supabase-js'
import { randomInt } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  chargerEnvEssais,
  MESSAGE_PROJET,
  NOM_HOTEL_DEMO,
  projetEssaiConfirme,
  verifierBaseEffacable,
} from './garde-essais.mjs'

// Fichier de réglages introuvable : le même message que les essais (scripts/garde-essais.mjs).
let FICHIER_ENV
try {
  FICHIER_ENV = chargerEnvEssais()
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
const DOMAINE = '@roomsignal.invalid'
const FUSEAU = 'Europe/Zurich'

const { SUPABASE_PROJECT_REF: ref, SUPABASE_URL: url, SUPABASE_ANON_KEY: anon, SUPABASE_SERVICE_ROLE_KEY: service } = process.env
if (!projetEssaiConfirme()) {
  console.error(MESSAGE_PROJET)
  process.exit(1)
}
if (!anon || !service) {
  console.error(`Refusé : SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY doivent être dans ${FICHIER_ENV}.`)
  process.exit(1)
}

const sansSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
const admin = createClient(url, service, sansSession)
try {
  await verifierBaseEffacable(admin)
} catch (e) {
  console.error(e.message)
  process.exit(1)
}

function verifier(r, quoi) {
  if (r.error) throw new Error(`${quoi} : ${r.error.message ?? JSON.stringify(r.error)}`)
  return r.data
}

/** Appel HTTPS d'une fonction Edge, comme le site (clé anon, jeton de session s'il y en a un). */
async function fonction(nom, corps, jeton = anon) {
  const r = await fetch(`${url}/functions/v1/${nom}`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${jeton}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  })
  const json = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`${nom} ${corps.action ?? ''} : ${r.status} ${json.erreur ?? ''}`)
  return json
}

/** Code à 6 chiffres sans suite évidente (le serveur refuse 000000, 123456, 654321…). */
function codeAuHasard() {
  for (;;) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const c = [...code].map(Number)
    const pas = c.slice(1).map((v, i) => v - c[i])
    if (pas.every((p) => p === 0) || pas.every((p) => p === 1) || pas.every((p) => p === -1)) continue
    return code
  }
}

const jourDans = (fuseau) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

// ───────── 1. Tout vider ─────────
console.log('1/6 Vidage de la base d’essai…')
const VAGUES = [
  [['notifications_lues', 'notification_id'], ['signalements', 'id'], ['preparation', 'jour'],
   ['menages', 'id'], ['journees', 'jour'], ['activite', 'id'], ['tentatives_connexion', 'id']],
  [['notifications', 'id']],
  [['personnes', 'id'], ['chambres', 'id']],
  [['types_chambre', 'id'], ['reglages', 'id']],
]
for (const vague of VAGUES) {
  await Promise.all(vague.map(async ([table, col]) => verifier(await admin.from(table).delete().not(col, 'is', null), `vider ${table}`)))
}
const { data: liste, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
if (error) throw new Error(`listUsers : ${error.message}`)
for (const u of liste.users.filter((u) => u.email?.endsWith(DOMAINE))) {
  verifier(await admin.auth.admin.deleteUser(u.id), 'deleteUser')
}
verifier(
  await admin.from('reglages').insert({
    id: true,
    nom_hotel: NOM_HOTEL_DEMO,
    fuseau: FUSEAU,
    motifs_signalement: ['Ampoule', 'Linge manquant', 'Fuite', 'Chauffage', 'Objet oublié', 'Minibar', 'Dégât'],
    commentaires_controle: ['Rien à signaler', 'Poussière', 'Salle de bain', 'Linge manquant', 'Vitres', 'Poubelles'],
  }),
  'reglages',
)

// ───────── 2. Premier compte (direction), puis connexion par code ─────────
console.log('2/6 Premier compte et connexion de la direction…')
const codes = { DIRECTION: codeAuHasard() }
await fonction('personnes', { action: 'premier_compte', prenom: 'Direction', code: codes.DIRECTION })
const { token_hash } = await fonction('connexion', { code: codes.DIRECTION, appareil: 'semer-demo' })
const direction = createClient(url, anon, sansSession)
const ouverture = await direction.auth.verifyOtp({ token_hash, type: 'magiclink' })
if (ouverture.error) throw new Error(`verifyOtp : ${ouverture.error.message}`)
const jeton = ouverture.data.session.access_token

// ───────── 3. Équipe ─────────
console.log('3/6 Création de l’équipe…')
const personnes = {}
for (const [prenom, role] of [['Sofia', 'controleuse'], ['Ana', 'employe'], ['Marta', 'employe'], ['Elena', 'employe']]) {
  const r = await fonction('personnes', { action: 'creer', prenom, role }, jeton)
  personnes[prenom] = r.id
  codes[prenom.toUpperCase()] = r.code
}

// ───────── 4. Types et chambres (comme la maquette) ─────────
console.log('4/6 Types et 38 chambres…')
const types = {}
for (const nom of ['Simple', 'Double', 'Famille', 'Suite']) {
  types[nom] = verifier(await direction.rpc('ajouter_type', { p_nom: nom }), `type ${nom}`)
}
const serie = (de, a) => Array.from({ length: a - de + 1 }, (_, i) => de + i)
const NUMEROS = [...serie(101, 112), ...serie(201, 212), ...serie(301, 308), ...serie(401, 406)]
// Même règle que la maquette : la 1 de chaque étage est simple, les 7 et 8 familiales, le 4e étage en suites.
const typeDe = (n) => (Math.floor(n / 100) === 4 ? 'Suite' : n % 100 === 1 ? 'Simple' : n % 100 === 7 || n % 100 === 8 ? 'Famille' : 'Double')
for (const n of NUMEROS) {
  verifier(
    await direction.rpc('creer_chambres', { p_nombre: 1, p_premier: n, p_etage: Math.floor(n / 100), p_type: types[typeDe(n)] }),
    `chambre ${n}`,
  )
}

// ───────── 5. Préparer et envoyer la journée ─────────
console.log('5/6 Préparation et envoi de la journée…')
const jour = jourDans(FUSEAU)
const DEPARTS = [101, 104, 107, 110, 202, 205, 209, 212, 301, 304, 307, 402, 405, 406]
const LIBRES = [103, 108, 203, 210, 303, 306, 401, 404]
// 1er étage : Ana ; 2e : Marta ; 3e et 4e : Elena (comme la maquette).
const personneDe = (n) => [null, personnes.Ana, personnes.Marta, personnes.Elena, personnes.Elena][Math.floor(n / 100)]
const chambres = verifier(await direction.from('chambres').select('id, numero'), 'chambres')
for (const c of chambres) {
  const n = Number(c.numero)
  const choix = LIBRES.includes(n) ? 'rien' : DEPARTS.includes(n) ? 'depart' : 'recouche'
  verifier(
    await direction.rpc('preparer', { p_jour: jour, p_chambre: c.id, p_choix: choix, p_personne: choix === 'rien' ? null : personneDe(n) }),
    `préparer ${n}`,
  )
}
const prevenues = verifier(await direction.rpc('envoyer_preparation', { p_jour: jour }), 'envoyer')
await direction.auth.signOut({ scope: 'local' })

// ───────── 6. Codes dans le fichier de réglages des essais (jamais affichés) ─────────
console.log('6/6 Écriture des codes dans le fichier de réglages des essais…')
const nouvelles = Object.entries(codes).map(([nom, code]) => `DEMO_CODE_${nom}=${code}`)
const gardees = readFileSync(FICHIER_ENV, 'utf8')
  .split('\n')
  .filter((ligne) => !/^DEMO_CODE_(DIRECTION|SOFIA|ANA|MARTA|ELENA)=/.test(ligne))
while (gardees.length && gardees.at(-1) === '') gardees.pop()
writeFileSync(FICHIER_ENV, [...gardees, ...nouvelles, ''].join('\n'))

console.log(`Terminé : 5 personnes, ${chambres.length} chambres, journée du ${jour} envoyée (${prevenues} personnes prévenues).`)
console.log('Codes : voir DEMO_CODE_* dans le fichier de réglages des essais (ROOMSIGNAL_ENV, .env.essais ou .roomsignal-local).')
