// File d'attente des appels de « Préparer la journée ».
// Sans React ni réseau : testée seule (tests/unite/preparer-file.test.ts).
//
// Pourquoi une file : la direction clique vite (plusieurs chambres, puis « Envoyer »). Les appels doivent partir
// un par un, dans l'ordre des clics, et l'envoi ne doit partir que si tout ce qui a été cliqué avant lui a bien
// été enregistré : ce qui part chez le personnel est alors exactement ce que la direction voyait.
//
// Une seule file pour tout le site (`filePreparation`, plus bas) : elle survit au changement de jour ou d'onglet.
// Un changement cliqué juste avant de passer à « Demain » est donc enregistré (pour SON jour) avant
// un envoi fait ensuite.
//
// Couche « confirmé, en attente de lecture » : un changement que le serveur a accepté mais qu'aucune lecture
// appliquée ne montre encore (relecture lente ou en échec) reste affiché, sans occuper la file : l'écran montre
// la bonne valeur et « Envoyer » reste possible (le serveur l'a). Il n'est retiré qu'une fois une lecture
// appliquée (lancée après lui) à l'écran.
import type { ValeurLigne } from './regles'

/** Issue d'un appel : réussi, refusé par le serveur, ou perdu faute de réseau. */
export type Issue = 'ok' | 'refuse' | 'reseau'

/** Réussite dont la relecture n'est pas encore à l'écran : la promesse se résout quand une lecture appliquée le montre. */
export interface EnAttenteDeLecture {
  lectureAppliquee: Promise<unknown>
}

/** Un changement en attente dans la file (pour l'afficher sans attendre). */
export interface ElementFile<V> {
  /** `jour|chambre` : une chambre d'un jour. */
  cle: string
  numero: number
  valeur: V
}

export interface EtatFile<V> {
  /** Changements cliqués pas encore finis, ou confirmés mais pas encore relus : le plus récent de chaque chambre. */
  modifications: ElementFile<V>[]
  /** Vrai tant qu'un appel (changement, envoi, annulation) attend ou tourne. */
  occupee: boolean
}

export interface File<V> {
  /**
   * Met un changement dans la file. `travail` fait l'appel ; il doit se résoudre dès l'échec de l'appel (l'écran
   * revient alors en arrière), et après la relecture en cas de réussite (l'écran ne « clignote » pas).
   * Un changement dépassé par un plus récent de la même chambre, encore dans la file, n'est pas envoyé ('depasse').
   * `travail` peut aussi rendre `{ lectureAppliquee }` (réussi, relecture pas encore à l'écran) : la place dans la
   * file est libérée (issue 'ok') mais la valeur reste affichée jusqu'à cette lecture (voir l'en-tête).
   */
  modifier(cle: string, valeur: V, travail: () => Promise<Issue | EnAttenteDeLecture>): Promise<Issue | 'depasse'>
  /**
   * Met un envoi dans la file. Il part seulement si aucun changement en attente au moment du clic n'a échoué ;
   * sinon `{ lance: false }` (et le prochain envoi pourra partir).
   */
  envoyer<R>(travail: () => Promise<R>): Promise<{ lance: true; valeur: R } | { lance: false }>
  /** Met une action dans la file, sans condition (« Annuler »). */
  apres<R>(travail: () => Promise<R>): Promise<R>
  /** Nombre de changements perdus faute de réseau depuis le dernier appel, remis à zéro (un seul message groupé). */
  prendreReseau(): number
  etat(): EtatFile<V>
  /** Prévient à chaque changement d'état. Renvoie la fonction qui désabonne. */
  abonner(rappel: () => void): () => void
}

export function creerFile<V>(): File<V> {
  let chaine: Promise<unknown> = Promise.resolve()
  let numero = 0 // dernier numéro donné
  let fini = 0 // numéro du dernier élément terminé (la file les termine dans l'ordre)
  let dernierEchec = 0 // numéro du dernier changement en échec
  let actifs = 0 // éléments en attente ou en cours
  let reseau = 0
  let modifications: ElementFile<V>[] = []
  const dernierDe = new Map<string, number>() // numéro du changement le plus récent de chaque chambre
  let etat: EtatFile<V> = { modifications, occupee: false }
  const abonnes = new Set<() => void>()

  // Nouvel objet à chaque changement : React compare les états par identité.
  const publier = () => {
    etat = { modifications, occupee: actifs > 0 }
    abonnes.forEach((f) => f())
  }

  /** Ajoute un élément à la file ; la promesse rendue se résout une fois sa place libérée. */
  function ajouter<R>(n: number, travail: () => Promise<R>): Promise<R> {
    actifs++
    publier()
    const terminer = () => {
      fini = n
      actifs--
      publier()
    }
    const fin = chaine.then(travail).then(
      (v) => {
        terminer()
        return v
      },
      (e) => {
        terminer()
        throw e
      },
    )
    chaine = fin.catch(() => {})
    return fin
  }

  return {
    modifier(cle, valeur, travail) {
      const n = ++numero
      dernierDe.set(cle, n)
      // Affichage : ce changement remplace un plus ancien de la même chambre.
      modifications = [...modifications.filter((m) => m.cle !== cle), { cle, numero: n, valeur }]
      const retirer = () => {
        modifications = modifications.filter((m) => m.numero !== n)
      }
      return ajouter(n, async () => {
        if (dernierDe.get(cle) !== n) return 'depasse' as const
        const resultat = await travail().catch(() => 'reseau' as const)
        if (typeof resultat === 'object') {
          // Confirmé par le serveur, pas encore relu : reste affiché jusqu'à la lecture (même en échec, on retire :
          // l'écran revient alors à la dernière lecture, jamais bloqué pour toujours).
          void resultat.lectureAppliquee
            .catch(() => {})
            .then(() => {
              retirer()
              publier()
            })
          return 'ok' as const
        }
        const issue: Issue = resultat
        if (issue !== 'ok') dernierEchec = n
        if (issue === 'reseau') reseau++
        retirer()
        return issue
      })
    },

    envoyer(travail) {
      // Tout ce qui est fini au moment du clic a été vu par la direction ; ce qui est encore en attente doit réussir.
      const vu = fini
      return ajouter(++numero, async () => {
        if (dernierEchec > vu) return { lance: false as const }
        return { lance: true as const, valeur: await travail() }
      })
    },

    apres(travail) {
      return ajouter(++numero, travail)
    },

    prendreReseau() {
      const n = reseau
      reseau = 0
      return n
    },

    etat: () => etat,

    abonner(rappel) {
      abonnes.add(rappel)
      return () => abonnes.delete(rappel)
    },
  }
}

/**
 * Relit (`relire`, vrai quand une lecture lancée après l'appel est à l'écran) toutes les `attente` ms jusqu'à
 * réussir, ou jusqu'à ce que l'écran soit démonté (`estActif` faux) : une nouvelle visite du jour relit tout
 * avant d'afficher quoi que ce soit. Sert à la couche « confirmé, en attente de lecture ».
 */
export async function suivreLecture(relire: () => Promise<boolean>, estActif: () => boolean, attente = 5000): Promise<void> {
  while (estActif()) {
    await new Promise((fin) => setTimeout(fin, attente))
    if (!estActif()) return
    if (await relire().catch(() => false)) return
  }
}

/** La file de l'onglet, commune à tout le site (voir en tête de fichier). */
export const filePreparation = creerFile<ValeurLigne>()
