// Fonctions de date : le « jour » d'un hôtel est celui de son fuseau, pas celui de l'appareil.

/** Fuseau utilisé tant que les réglages ne sont pas lus : valeur par défaut de la base (reglages.fuseau). */
export const FUSEAU_PAR_DEFAUT = 'Europe/Zurich'

/** Horodatage « maintenant » au format renvoyé par la base (ISO, +00:00), pour les mises à jour optimistes. */
export function horodatage(date: Date = new Date()): string {
  return date.toISOString().replace('Z', '+00:00')
}

const JOURS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi']
const MOIS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
]

/** Jour local (AAAA-MM-JJ) dans le fuseau donné. */
export function jourDans(fuseau: string, maintenant: Date = new Date()): string {
  // La locale « sv-SE » formate nativement en AAAA-MM-JJ.
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: fuseau,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(maintenant)
}

/** Heure locale au format « 10 h 42 ». */
export function heure(iso: string, fuseau: string): string {
  const parties = new Intl.DateTimeFormat('fr-FR', {
    timeZone: fuseau,
    hour: 'numeric',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  const h = parties.find((p) => p.type === 'hour')?.value ?? '0'
  const m = parties.find((p) => p.type === 'minute')?.value ?? '00'
  return `${Number(h)} h ${m}`
}

function enUtc(jour: string): Date {
  const [a, m, j] = jour.split('-').map(Number)
  return new Date(Date.UTC(a, m - 1, j))
}

/** « Mercredi 2 décembre », « Mardi 1er décembre » à partir de AAAA-MM-JJ (calcul en UTC : aucun décalage d'appareil). */
export function dateLongue(jour: string): string {
  const d = enUtc(jour)
  const j = d.getUTCDate()
  return `${JOURS[d.getUTCDay()]} ${j === 1 ? '1er' : j} ${MOIS[d.getUTCMonth()]}`
}

/** Ajoute n jours (négatif possible) à un jour AAAA-MM-JJ. */
export function decaler(jour: string, n: number): string {
  const d = enUtc(jour)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
