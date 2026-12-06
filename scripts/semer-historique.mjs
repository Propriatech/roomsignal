// Historique de démonstration : 7 jours passés fictifs (J-1 à J-7), pour l'onglet « Historique » de la direction.
// Lancer depuis la racine du dépôt, APRÈS npm run demo:semer : npm run demo:historique
//
// Utilise l'équipe et les chambres déjà semées (employés actifs, chambres actives). Données déterministes :
// relancer le script donne exactement les mêmes 7 jours (il efface d'abord ces 7 jours, et seulement eux).
// Ne tourne que sur le projet d'essai. N'affiche jamais une clé.
import { createClient } from '@supabase/supabase-js'
import { chargerEnvEssais, MESSAGE_PROJET, projetEssaiConfirme, verifierBaseEffacable } from './garde-essais.mjs'

// Garde-fous communs : voir scripts/garde-essais.mjs. Fichier de réglages introuvable : même message que les essais.
let FICHIER_ENV
try {
  FICHIER_ENV = chargerEnvEssais()
} catch (e) {
  console.error(e.message)
  process.exit(1)
}
const FUSEAU = 'Europe/Zurich'
const NB_JOURS = 7

const { SUPABASE_PROJECT_REF: ref, SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: service } = process.env
if (!projetEssaiConfirme()) {
  console.error(MESSAGE_PROJET)
  process.exit(1)
}
if (!service) {
  console.error(`Refusé : SUPABASE_SERVICE_ROLE_KEY doit être dans ${FICHIER_ENV}.`)
  process.exit(1)
}

const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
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

const jourDans = (fuseau, date = new Date()) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: fuseau, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)

/** Jour AAAA-MM-JJ décalé de n jours. */
function decaler(jour, n) {
  const d = new Date(`${jour}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Heure locale de l'hôtel (minutes depuis minuit) → horodatage ISO, en tenant compte de l'heure d'été. */
function aLHeure(jour, minutes) {
  const midiUtc = new Date(`${jour}T12:00:00Z`)
  const decalage = new Intl.DateTimeFormat('en-US', { timeZone: FUSEAU, timeZoneName: 'shortOffset' })
    .formatToParts(midiUtc)
    .find((p) => p.type === 'timeZoneName').value // « GMT+1 », « GMT+2 »
  const heures = Number(decalage.replace('GMT', '') || 0)
  return new Date(Date.parse(`${jour}T00:00:00Z`) + (minutes - heures * 60) * 60_000).toISOString()
}

// ───────── Équipe et chambres semées ─────────
const reglages = verifier(await admin.from('reglages').select('fuseau').maybeSingle(), 'reglages')
const fuseau = reglages?.fuseau ?? FUSEAU
const employes = verifier(
  await admin.from('personnes').select('id, prenom').eq('role', 'employe').eq('active', true).order('prenom'),
  'personnes',
)
const chambres = verifier(await admin.from('chambres').select('id, numero').eq('active', true), 'chambres').sort((a, b) =>
  a.numero.localeCompare(b.numero, 'fr', { numeric: true }),
)
if (employes.length === 0 || chambres.length < 30) {
  console.error('Refusé : lancez d’abord npm run demo:semer (équipe et chambres de démonstration).')
  process.exit(1)
}

const aujourdhui = jourDans(fuseau)
const jours = Array.from({ length: NB_JOURS }, (_, i) => decaler(aujourdhui, -(i + 1)))

// ───────── 1. Effacer ces 7 jours ─────────
console.log(`1/3 Effacement des jours ${jours.at(-1)} à ${jours[0]}…`)
verifier(await admin.from('signalements').delete().in('jour', jours), 'vider signalements')
verifier(await admin.from('menages').delete().in('jour', jours), 'vider menages')
verifier(await admin.from('journees').delete().in('jour', jours), 'vider journees')

// ───────── 2. Ménages ─────────
console.log('2/3 Ménages, notes et reprises…')
const MOTIFS = ['Ampoule', 'Linge manquant', 'Fuite', 'Chauffage', 'Minibar', 'Objet oublié']
const DETAILS = [null, 'Au-dessus du lavabo', null, 'Signalé à la réception']
const menages = []
const signalements = []
jours.forEach((jour, d) => {
  const i = d + 1 // 1 = hier
  const nombre = 18 + ((i * 5) % 9) // de 18 à 26 chambres
  const nonFaites = i === 2 ? 2 : i === 5 ? 1 : 0 // deux jours avec des chambres restées à faire
  const parPersonne = new Map(employes.map((e) => [e.id, 0]))
  for (let k = 0; k < nombre; k++) {
    const personne = employes[k % employes.length]
    const rang = parPersonne.get(personne.id) + 1
    parPersonne.set(personne.id, rang)
    const derniere = k >= nombre - nonFaites
    // Heure de fin : 8 h 30 + 28 min par chambre de la personne, décalée selon la personne et le jour.
    const fin = 8 * 60 + 30 + rang * 28 + (k % employes.length) * 9 + ((i * 7) % 13)
    const controlee = !derniere && (k + i) % 6 !== 0
    const note = controlee ? ((k + i) % 11 === 0 ? 1 : (k + i) % 4 === 0 ? 2 : 3) : null
    const reprise = !derniere && i % 3 === 0 && k === 2
    menages.push({
      jour,
      chambre_id: chambres[(k + i * 5) % chambres.length].id,
      type: (k * 7 + i) % 3 === 0 ? 'depart' : 'recouche',
      personne_id: personne.id,
      priorite: rang,
      statut: derniere ? 'afaire' : controlee ? 'controle' : 'termine',
      termine_a: derniere ? null : aLHeure(jour, fin),
      controle_a: controlee ? aLHeure(jour, fin + 20) : null,
      note,
      commentaire: null,
      reprise_motif: reprise ? 'Vitres' : null,
      reprise_a: reprise ? aLHeure(jour, fin - 15) : null,
      client_present_a: null,
    })
  }
  // 0, 1 ou 2 signalements selon le jour.
  for (let s = 0; s < i % 3; s++) {
    const m = menages[menages.length - nombre + s * 5]
    signalements.push({
      jour,
      chambre_id: m.chambre_id,
      personne_id: m.personne_id,
      motifs: [MOTIFS[(i + s * 2) % MOTIFS.length]],
      detail: DETAILS[(i + s) % DETAILS.length],
      photo_chemin: null,
      cree_a: aLHeure(jour, 9 * 60 + 10 + s * 47 + i * 3),
    })
  }
})
// Jamais deux fois la même chambre un même jour : (k + i * 5) % n est différent pour chaque k < 26 < n (30 chambres au moins).
verifier(await admin.from('journees').insert(jours.map((jour) => ({ jour, envoyee_a: aLHeure(jour, 6 * 60 + 45) }))), 'journees')
verifier(await admin.from('menages').insert(menages), 'menages')

// ───────── 3. Signalements ─────────
console.log('3/3 Signalements…')
if (signalements.length) verifier(await admin.from('signalements').insert(signalements), 'signalements')

console.log(`Terminé : ${NB_JOURS} jours, ${menages.length} ménages, ${signalements.length} signalements.`)
