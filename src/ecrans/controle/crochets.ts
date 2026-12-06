'use client'
// Petits crochets (hooks) de l'écran de contrôle.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { supabase } from '@/lib/supabase'

const LARGE = '(min-width: 1024px)'

/** Vrai sur un écran d'ordinateur : la fiche s'ouvre alors dans un panneau de côté, pas dans une feuille. */
export function useEcranLarge(): boolean {
  const abonner = useCallback((rappel: () => void) => {
    const mq = window.matchMedia(LARGE)
    mq.addEventListener('change', rappel)
    return () => mq.removeEventListener('change', rappel)
  }, [])
  return useSyncExternalStore(
    abonner,
    () => window.matchMedia(LARGE).matches,
    () => false, // export statique : pas de fenêtre au moment de la construction
  )
}

/**
 * Prénoms des personnes (id → prénom), pour dire « Ana, départ… ».
 * Seules les colonnes permises sont lues (jamais select('*') sur `personnes`).
 * `personnes` n'est pas suivi en temps réel : on relit quand un id inconnu apparaît (`besoin`), ou après un échec (5 s).
 */
export function usePrenoms(besoin: string[]): Map<string, string> {
  const [prenoms, setPrenoms] = useState<Map<string, string> | null>(null)
  const enCours = useRef(false)
  const monte = useRef(true)
  const [essai, setEssai] = useState(0) // change pour relancer une lecture après un échec
  const aLire = prenoms === null || besoin.some((id) => !prenoms.has(id))
  const dernierBesoin = useRef(besoin)
  useEffect(() => {
    dernierBesoin.current = besoin
  })

  useEffect(() => {
    monte.current = true
    return () => {
      monte.current = false
    }
  }, [])

  useEffect(() => {
    if (!aLire || enCours.current) return
    enCours.current = true
    void (async () => {
      const { data, error } = await supabase.from('personnes').select('id, prenom, role, active')
      enCours.current = false
      if (!monte.current) return
      if (error || !data) {
        setTimeout(() => monte.current && setEssai((n) => n + 1), 5000)
        return
      }
      // Un id absent de la base ne relance pas de lecture en boucle : il est noté « Personne ».
      const carte = new Map(data.map((p) => [p.id, p.prenom]))
      for (const id of dernierBesoin.current) if (!carte.has(id)) carte.set(id, 'Personne')
      setPrenoms(carte)
    })()
  }, [aLire, essai])

  return prenoms ?? new Map()
}

/** L'heure actuelle, rafraîchie toutes les 15 s (« Heure enregistrée automatiquement : 10 h 42 »). */
export function useMaintenant(): Date {
  const [maintenant, setMaintenant] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setMaintenant(new Date()), 15_000)
    return () => clearInterval(t)
  }, [])
  return maintenant
}
