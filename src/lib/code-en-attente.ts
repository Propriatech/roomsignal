'use client'
// Le code tout juste créé ou changé, en attente d'être noté par la direction (montré UNE seule fois).
//
// Pourquoi ici, et pas dans l'état d'un composant : le code arrive du serveur avant la relecture de l'écran
// (qui peut prendre quelques secondes). Si la personne change d'onglet pendant ce temps, l'onglet « Réglages »
// est démonté et un état React serait perdu, avec le code, pour toujours. Gardé dans une variable du module,
// il survit au changement d'onglet et l'encadré réapparaît au retour.
//
// Seulement en mémoire, le temps de la page : jamais dans localStorage, l'adresse ou la console.
// Effacé par « J’ai noté le code », à la déconnexion (session.tsx, y compris l'événement SIGNED_OUT venu d'un autre
// onglet : le code ne doit jamais être montré à la personne suivante) et quand la personne est désactivée.
// Un rechargement de la page l'efface aussi (la mémoire repart de zéro).
import { useSyncExternalStore } from 'react'

export interface CodeEnAttente {
  /** id de la personne dont c'est le code. */
  personneId: string
  prenom: string
  code: string
  /** 'creation' : nouvelle personne ; 'changement' : code d'une autre personne.
   *  (Son propre code n'est jamais montré : la direction le tape elle-même, deux fois.) */
  cas: 'creation' | 'changement'
  /** Vrai une fois la personne vue dans la liste lue (sert à savoir si elle en a disparu ensuite). */
  vu: boolean
}

let courant: CodeEnAttente | null = null
const ecouteurs = new Set<() => void>()
const prevenir = () => ecouteurs.forEach((e) => e())

/** Garde le code (remplace l'éventuel précédent : l'écran empêche d'en produire un second avant « J’ai noté »). */
export function poserCode(c: Omit<CodeEnAttente, 'vu'>): void {
  courant = { ...c, vu: false }
  prevenir()
}

/** Oublie le code. */
export function effacerCode(): void {
  if (!courant) return
  courant = null
  prevenir()
}

/** À appeler à chaque événement de connexion de Supabase (session.tsx) : une déconnexion oublie le code. */
export function surEvenementAuth(evenement: string): void {
  if (evenement === 'SIGNED_OUT') effacerCode()
}

/** Note que la personne du code est bien dans la liste lue. */
export function marquerVu(): void {
  if (!courant || courant.vu) return
  courant = { ...courant, vu: true }
  prevenir()
}

export function lireCode(): CodeEnAttente | null {
  return courant
}

function abonner(e: () => void) {
  ecouteurs.add(e)
  return () => {
    ecouteurs.delete(e)
  }
}

/** Le code en attente (null s'il n'y en a pas), relu à chaque changement. */
export function useCodeEnAttente(): CodeEnAttente | null {
  return useSyncExternalStore(abonner, lireCode, () => null)
}
