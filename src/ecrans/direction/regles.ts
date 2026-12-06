// Règles de l'onglet « Suivi » de la direction : regroupement des chambres à faire par personne,
// calcul du rang visé par les flèches ou le glisser-déposer, ordre optimiste, avancement.
// Fichier sans React ni réseau : testé seul (tests/unite/direction.test.ts).
import { clientPresent, ordonner, type MenageEcran } from '@/lib/ordre'

/** Les chambres à faire d'une personne. */
export interface GroupeAFaire {
  personneId: string
  /** Chambres que la direction peut déplacer, dans l'ordre de la liste (rang 1 = la première). */
  mobiles: MenageEcran[]
  /** Chambres « client présent » : toujours en fin de liste, le serveur refuse de les déplacer. */
  clients: MenageEcran[]
}

/** Compare deux prénoms en français (« Élodie » avec les E). */
const parNom = (nomDe: (id: string) => string) => (a: string, b: string) =>
  nomDe(a).localeCompare(nomDe(b), 'fr') || (a < b ? -1 : a > b ? 1 : 0)

/**
 * Les chambres à faire, groupées par personne (personnes rangées par prénom).
 * Dans chaque groupe : l'ordre de la liste de la personne (même règle que la vue `menages_ordonnes`),
 * les « client présent » à part, à la fin. Les personnes sans chambre à faire n'ont pas de groupe.
 */
export function grouperAFaire(menages: MenageEcran[], nomDe: (id: string) => string): GroupeAFaire[] {
  const parPersonne = new Map<string, MenageEcran[]>()
  for (const m of menages) {
    if (m.statut !== 'afaire') continue
    parPersonne.set(m.personne_id, [...(parPersonne.get(m.personne_id) ?? []), m])
  }
  return [...parPersonne.keys()].sort(parNom(nomDe)).map((personneId) => {
    const liste = ordonner(parPersonne.get(personneId) ?? [])
    return {
      personneId,
      mobiles: liste.filter((m) => !clientPresent(m)),
      clients: liste.filter(clientPresent),
    }
  })
}

/**
 * Rang visé (à partir de 1) par la flèche « monter » ou « descendre », parmi les chambres déplaçables de la personne.
 * null : pas de mouvement possible (déjà en tête, déjà la dernière déplaçable, ou chambre inconnue).
 */
export function rangFleche(mobiles: { id: string }[], id: string, sens: 'monter' | 'descendre'): number | null {
  const i = mobiles.findIndex((m) => m.id === id)
  if (i < 0) return null
  const cible = sens === 'monter' ? i - 1 : i + 1
  if (cible < 0 || cible >= mobiles.length) return null
  return cible + 1
}

/** Glisser-déposer : position d'arrivée = nombre de lignes (les autres) dont le milieu est au-dessus du pointeur. */
export function indexDepot(milieux: number[], y: number): number {
  return milieux.filter((m) => m < y).length
}

/**
 * Rang visé par un dépôt à la position `index` (0 = tout en haut) parmi les AUTRES chambres déplaçables.
 * Borné entre 1 et le nombre de chambres déplaçables : on ne passe jamais derrière un « client présent ».
 * null si la chambre ne bouge pas, ou si elle est inconnue.
 */
export function rangDepot(mobiles: { id: string }[], id: string, index: number): number | null {
  const actuel = mobiles.findIndex((m) => m.id === id)
  if (actuel < 0) return null
  const cible = Math.min(Math.max(index, 0), mobiles.length - 1)
  return cible === actuel ? null : cible + 1
}

/** Ordre optimiste : la liste d'ids avec `id` placé au rang `rang` (borné entre 1 et n). Nouvelle liste. */
export function deplacerDansListe(ids: string[], id: string, rang: number): string[] {
  if (!ids.includes(id)) return [...ids]
  const autres = ids.filter((x) => x !== id)
  const place = Math.min(Math.max(rang, 1), ids.length) - 1
  return [...autres.slice(0, place), id, ...autres.slice(place)]
}

/**
 * Range les chambres déplaçables lues selon un ordre en attente (déplacement envoyé, pas encore relu).
 * Les ids disparus entre-temps (chambre terminée…) sont ignorés ; une chambre absente de l'ordre va à la fin.
 */
export function appliquerOrdre<T extends { id: string }>(mobiles: T[], ordre: string[] | undefined): T[] {
  if (!ordre) return mobiles
  const place = new Map(ordre.map((id, i) => [id, i]))
  const rang = (m: T) => place.get(m.id) ?? ordre.length
  // sort est stable : à égalité (chambres absentes de l'ordre), l'ordre lu est gardé.
  return [...mobiles].sort((a, b) => rang(a) - rang(b))
}

/** Compteurs d'avancement. « Faites » = terminées + contrôlées. */
export interface Avancement {
  total: number
  faites: number
  terminees: number
  controlees: number
  afaire: number
}

export function avancementGlobal(menages: MenageEcran[]): Avancement {
  const terminees = menages.filter((m) => m.statut === 'termine').length
  const controlees = menages.filter((m) => m.statut === 'controle').length
  return {
    total: menages.length,
    faites: terminees + controlees,
    terminees,
    controlees,
    afaire: menages.length - terminees - controlees,
  }
}

export interface AvancementPersonne extends Avancement {
  personneId: string
  /** Toutes ses chambres sont faites. */
  aTermine: boolean
}

/** Avancement de chaque personne qui a des chambres aujourd'hui, rangé par prénom. */
export function avancementParPersonne(menages: MenageEcran[], nomDe: (id: string) => string): AvancementPersonne[] {
  const personnes = [...new Set(menages.map((m) => m.personne_id))].sort(parNom(nomDe))
  return personnes.map((personneId) => {
    const a = avancementGlobal(menages.filter((m) => m.personne_id === personneId))
    return { personneId, ...a, aTermine: a.total > 0 && a.afaire === 0 }
  })
}

// ───────── Focus après un déplacement ─────────
// Quand React change une ligne de place, le bouton qui avait le focus peut le perdre (focus sur <body>) :
// l'utilisateur du clavier serait renvoyé en haut de la page. On note donc quelle commande rendre (« marque »),
// au moment où le déplacement est vraiment lancé, et on décide à chaque rendu.

/** La commande à garder sous le focus (id du bouton) pour le déplacement numéro `jeton`. */
export interface MarqueFocus {
  id: string
  jeton: number
  /** Vrai tant que le déplacement n'est pas fini (la relecture peut encore déplacer la ligne). */
  enCours: boolean
}

export type DecisionFocus = 'rien' | 'rendre' | 'rendre-et-effacer' | 'effacer'

/**
 * Que faire du focus ? `idActif` : id de l'élément qui a le focus ('' s'il n'a pas d'id), null si le focus est perdu.
 * - focus perdu : le rendre (et oublier la marque si l'action est finie) ;
 * - focus sur la commande : rien tant que l'action dure, puis oublier la marque ;
 * - focus ailleurs : l'utilisateur est passé à autre chose, oublier la marque sans rien voler.
 */
export function decisionFocus(marque: MarqueFocus | null, idActif: string | null): DecisionFocus {
  if (!marque) return 'rien'
  if (idActif === null) return marque.enCours ? 'rendre' : 'rendre-et-effacer'
  if (idActif === marque.id) return marque.enCours ? 'rien' : 'effacer'
  return 'effacer'
}

/** Fin du déplacement `jeton` : seule SA marque est finie (un appui ignoré, jeton 0, ne touche à rien). */
export function finirMarque(marque: MarqueFocus | null, jeton: number): MarqueFocus | null {
  if (!marque || jeton === 0 || marque.jeton !== jeton) return marque
  return { ...marque, enCours: false }
}

/** Compare deux heures ISO pour un tri ; une heure absente (ou illisible) va toujours à la fin. Jamais NaN. */
export function comparerHeures(a: string | null, b: string | null, sens: 'croissant' | 'decroissant' = 'croissant'): number {
  const ta = a ? Date.parse(a) : NaN
  const tb = b ? Date.parse(b) : NaN
  const sansA = Number.isNaN(ta)
  const sansB = Number.isNaN(tb)
  if (sansA || sansB) return sansA === sansB ? 0 : sansA ? 1 : -1
  return sens === 'croissant' ? ta - tb : tb - ta
}
