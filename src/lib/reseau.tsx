'use client'
// État du réseau, partagé par tout le site : le bandeau « Pas de connexion » et les boutons d'action le lisent.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'

interface Reseau {
  /** Faux quand l'appareil est hors ligne ou qu'une source signale une panne (canal temps réel, appel échoué). */
  enLigne: boolean
  /**
   * Une source dit si elle fonctionne. `source` est un nom libre et stable, par exemple 'temps-reel'.
   * Un écran qui ouvre un canal temps réel appelle `signaler('temps-reel', statut === 'SUBSCRIBED')`
   * dans le rappel de `channel.subscribe(...)`, et `signaler('temps-reel', true)` en fermant le canal.
   */
  signaler(source: string, ok: boolean): void
}

const Contexte = createContext<Reseau>({ enLigne: true, signaler: () => {} })

export function FournisseurReseau({ children }: { children: React.ReactNode }) {
  // Au premier rendu on suppose « en ligne » (le rendu statique n'a pas de navigator), corrigé juste après.
  const [appareilEnLigne, setAppareilEnLigne] = useState(true)
  const [pannes, setPannes] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    const mettreAJour = () => setAppareilEnLigne(navigator.onLine)
    mettreAJour()
    window.addEventListener('online', mettreAJour)
    window.addEventListener('offline', mettreAJour)
    return () => {
      window.removeEventListener('online', mettreAJour)
      window.removeEventListener('offline', mettreAJour)
    }
  }, [])

  const signaler = useCallback((source: string, ok: boolean) => {
    setPannes((avant) => {
      if (ok === !avant.has(source)) return avant // rien ne change
      const apres = new Set(avant)
      if (ok) apres.delete(source)
      else apres.add(source)
      return apres
    })
  }, [])

  const valeur = useMemo(() => ({ enLigne: appareilEnLigne && pannes.size === 0, signaler }), [appareilEnLigne, pannes, signaler])
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>
}

/** `enLigne` pour désactiver les boutons d'action ; `signaler` pour déclarer une panne ou son retour. */
export function useReseau(): Reseau {
  return useContext(Contexte)
}
