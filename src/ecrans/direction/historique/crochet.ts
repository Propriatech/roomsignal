'use client'
// Lecture de l'historique (direction seulement).
//
// Les jours passés ne changent plus : pas de temps réel. On lit une fois à l'ouverture de l'onglet, puis seulement
// quand on le demande (« Réessayer », « Afficher plus de jours ») et quand le jour de l'hôtel change (après minuit,
// hier entre dans la liste). Une réponse arrivée après une demande plus récente est jetée.
import { useCallback, useEffect, useRef, useState } from 'react'
import { historique } from '@/lib/actions'
import { fuseauHotel } from '@/lib/fuseau'
import type { JourHistorique } from '@/lib/historique'
import { FUSEAU_PAR_DEFAUT } from '@/lib/jour'
import { useReseau } from '@/lib/reseau'
import { useJourCourant } from '@/lib/temps-reel'
import { JOURS_DEBUT, JOURS_MAX } from './regles'

export interface Historique {
  /** null tant qu'aucune lecture n'a réussi. */
  jours: JourHistorique[] | null
  /** Nombre de jours demandés à la dernière lecture réussie (30, puis 90). */
  demandes: number
  /** Une lecture est en cours. */
  enCours: boolean
  /** La dernière lecture a échoué (les jours déjà affichés restent). */
  echec: boolean
  /** Fuseau de l'hôtel, pour les heures. */
  fuseau: string
  /** Relit le même nombre de jours. */
  recharger(): void
  /** Lit 90 jours. */
  afficherPlus(): void
}

export function useHistorique(): Historique {
  const jourCourant = useJourCourant()
  const { signaler } = useReseau()
  const [jours, setJours] = useState<JourHistorique[] | null>(null)
  const [demandes, setDemandes] = useState(JOURS_DEBUT)
  const [enCours, setEnCours] = useState(false)
  const [echec, setEchec] = useState(false)
  const [fuseau, setFuseau] = useState(FUSEAU_PAR_DEFAUT)
  const derniere = useRef(0) // numéro de la dernière lecture lancée
  const voulus = useRef(JOURS_DEBUT) // nombre de jours à relire (« Réessayer », changement de jour)
  const actif = useRef(true)

  const lire = useCallback(
    async (nombre: number) => {
      const numero = ++derniere.current
      voulus.current = nombre
      setEnCours(true)
      const r = await historique(nombre)
      if (!actif.current || numero !== derniere.current) return
      setEnCours(false)
      // Seule une panne de réseau allume le bandeau « Pas de connexion » ; un refus, non.
      signaler('lecture-historique', r.ok || r.raison !== 'reseau')
      if (r.ok) {
        setJours(r.donnees)
        setDemandes(nombre)
        setEchec(false)
      } else {
        setEchec(true)
      }
    },
    [signaler],
  )

  useEffect(() => {
    actif.current = true
    void fuseauHotel()
      .then((f) => actif.current && setFuseau(f))
      .catch(() => {}) // fuseau par défaut en attendant ; il sera relu à la prochaine ouverture
    return () => {
      actif.current = false
      signaler('lecture-historique', true)
    }
  }, [signaler])

  // Première lecture tout de suite (sans attendre le jour de l'hôtel), puis seulement quand ce jour CHANGE
  // (minuit passé) : l'arrivée du premier jour connu ne relance pas une seconde lecture.
  const jourVu = useRef<string | null>(null)
  useEffect(() => {
    void lire(voulus.current)
  }, [lire])
  useEffect(() => {
    if (!jourCourant) return
    const avant = jourVu.current
    jourVu.current = jourCourant
    if (avant !== null && avant !== jourCourant) void lire(voulus.current)
  }, [jourCourant, lire])

  return {
    jours,
    demandes,
    enCours,
    echec,
    fuseau,
    recharger: useCallback(() => void lire(voulus.current), [lire]),
    afficherPlus: useCallback(() => void lire(JOURS_MAX), [lire]),
  }
}
