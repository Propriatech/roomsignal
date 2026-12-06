'use client'
// Le chemin commun des actions d'un écran (« Terminé », « Valider le contrôle », « Renvoyer »…) :
//  1. l'écran change tout de suite : changement « optimiste », numéroté, gardé à part ;
//  2. la fonction de la base est appelée ;
//  3. réussite : on relit la journée ; l'optimiste n'est retiré qu'une fois une lecture d'après l'action appliquée
//     (sinon la chambre « clignoterait » vers son ancien état). Relecture en échec : l'optimiste reste et on
//     réessaie toutes les 5 s, sans bloquer l'écran, jusqu'au démontage ;
//     échec de l'action : retour arrière immédiat + message ; relecture si le serveur a refusé.
// Un verrou (référence lue tout de suite, avant tout rendu) : une seule action à la fois, un double appui n'envoie rien.
// Le verrou est tenu au moins 600 ms. L'attente d'une relecture est bornée à 8 s : une lecture qui ne répond
// jamais ne laisse pas un bouton désactivé pour toujours. Rien n'est renvoyé tout seul au retour du réseau.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/composants/Toast'
import type { Resultat } from './actions'

export interface Delais {
  /** Durée minimum du verrou après un appui (ms). */
  antiDouble: number
  /** Attente entre deux relectures après une action réussie mais une lecture en échec (ms). */
  nouvelEssai: number
  /** Une relecture plus longue que ça compte comme un échec (ms). */
  lectureMax: number
}
export const DELAIS: Delais = { antiDouble: 600, nouvelEssai: 5000, lectureMax: 8000 }

const attendre = (ms: number) => new Promise<void>((fin) => setTimeout(fin, ms))

/** La promesse, ou `false` si elle n'a pas répondu dans le délai. */
export function avecDelai(p: Promise<boolean>, ms: number): Promise<boolean> {
  let minuterie: ReturnType<typeof setTimeout> | undefined
  const delai = new Promise<boolean>((fin) => {
    minuterie = setTimeout(() => fin(false), ms)
  })
  return Promise.race([p.catch(() => false), delai]).finally(() => clearTimeout(minuterie))
}

/** Ce dont l'exécuteur a besoin (fourni par le crochet useExecuter, ou par un essai). */
export interface OptionsExecuteur {
  /** Relit la journée : vrai si une lecture lancée après l'appel est à l'écran (voir useJournee). */
  recharger(): Promise<boolean>
  /** Pose le changement optimiste numéro `numero` sur la ligne `id`. */
  poser(id: string, numero: number, champs: object): void
  /** Retire le changement `numero` de la ligne `id` (s'il n'a pas été remplacé par un plus récent). */
  retirer(id: string, numero: number): void
  /** Affiche un message (toast). */
  afficher(message: string): void
  setOccupe(occupe: boolean): void
  /** Faux après le démontage de l'écran : arrête les relectures en attente. */
  estMonte(): boolean
  delais?: Partial<Delais>
}

export type Executer = <T extends object>(
  id: string,
  champs: T,
  appel: () => Promise<Resultat<unknown>>,
  /** Vrai : si une action est en cours, attendre qu'elle finisse (« Annuler ») au lieu d'ignorer l'appui. */
  patienter?: boolean,
) => Promise<boolean>

/** L'exécuteur, sans React : testé seul (tests/unite/actions-ecran.test.ts). */
export function creerExecuteur(o: OptionsExecuteur): Executer {
  const d = { ...DELAIS, ...o.delais }
  let verrou = false
  let compteur = 0
  const relire = () => avecDelai(o.recharger(), d.lectureMax)

  return async (id, champs, appel, patienter = false) => {
    while (verrou) {
      if (!patienter || !o.estMonte()) return false // double appui : ignoré
      await attendre(50)
    }
    verrou = true
    o.setOccupe(true)
    const debut = Date.now()
    const numero = ++compteur
    o.poser(id, numero, champs)

    const r = await appel()
    let applique = false
    if (r.ok) {
      applique = await relire()
      if (applique) o.retirer(id, numero)
    } else {
      o.retirer(id, numero) // retour arrière
      // 'session' : le fournisseur de session renvoie déjà à l'écran de connexion.
      if (r.raison !== 'session') o.afficher(r.message)
      // Refus (la chambre a changé entre-temps…) : on relit pour montrer l'état réel.
      if (r.raison === 'refuse') void relire()
    }

    await attendre(Math.max(0, d.antiDouble - (Date.now() - debut)))
    verrou = false
    o.setOccupe(false)

    // Action faite mais relecture impossible : on réessaie sans bloquer l'écran, puis on retire l'optimiste.
    if (r.ok && !applique) {
      void (async () => {
        while (o.estMonte()) {
          await attendre(d.nouvelEssai)
          if (!o.estMonte()) return
          if (await relire()) {
            o.retirer(id, numero)
            return
          }
        }
      })()
    }
    return r.ok
  }
}

/** Changement optimiste d'une ligne, numéroté pour ne retirer que le sien. */
export interface Changement<T> {
  numero: number
  champs: Partial<T>
}

/**
 * Le crochet des écrans : `executer` (voir plus haut), `occupe` (vrai pendant une action : boutons désactivés),
 * et `appliquer(lignes)` qui pose les changements optimistes sur les lignes lues.
 */
export function useExecuter<T extends { id: string }>({ recharger }: { recharger(): Promise<boolean> }) {
  const afficher = useToast()
  const [enAttente, setEnAttente] = useState<Record<string, Changement<T>>>({})
  const [occupe, setOccupe] = useState(false)
  const monte = useRef(true)
  useEffect(() => {
    monte.current = true
    return () => {
      monte.current = false
    }
  }, [])
  // Les fonctions changent d'un rendu à l'autre ; l'exécuteur (créé une fois) lit toujours les plus récentes.
  const dependances = useRef({ recharger, afficher })
  useEffect(() => {
    dependances.current = { recharger, afficher }
  })

  const [executeur] = useState(() =>
    creerExecuteur({
      recharger: () => dependances.current.recharger(),
      afficher: (m) => dependances.current.afficher(m),
      poser: (id, numero, champs) => setEnAttente((avant) => ({ ...avant, [id]: { numero, champs: champs as Partial<T> } })),
      retirer: (id, numero) =>
        setEnAttente((avant) => {
          if (avant[id]?.numero !== numero) return avant // un changement plus récent a pris la place
          const { [id]: _retire, ...reste } = avant
          return reste
        }),
      setOccupe,
      estMonte: () => monte.current,
    }),
  )

  const appliquer = useCallback(
    (lignes: T[]): T[] =>
      lignes.map((l) => {
        const c = enAttente[l.id]
        return c ? { ...l, ...c.champs } : l
      }),
    [enAttente],
  )

  return { executer: executeur as (id: string, champs: Partial<T>, appel: () => Promise<Resultat<unknown>>, patienter?: boolean) => Promise<boolean>, occupe, appliquer }
}
