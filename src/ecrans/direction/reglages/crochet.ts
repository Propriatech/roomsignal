'use client'
// Lecture des réglages (chambres, types, personnes), tenue à jour (direction seulement).
//
// Même principe que usePreparation (../preparer/crochet.ts) : à chaque changement annoncé, on relit tout,
// plusieurs changements rapprochés ne coûtant qu'une lecture. Le lecteur commun (creerLecteur) garde la plus récente.
//
// Limite connue : seule la table `chambres` est publiée en temps réel par la base (migration 0002) ; `types_chambre`
// et `personnes` ne le sont pas. Pour qu'un type ou une personne ajoutés sur un AUTRE appareil de la direction
// apparaissent quand même, on relit aussi toutes les 30 s et quand l'onglet du navigateur revient au premier plan.
// Nos propres actions relisent tout de suite (recharger).
import { useCallback, useEffect, useRef, useState } from 'react'
import { creerLecteur, type Lecteur } from '@/lib/lecture-recente'
import { useReseau } from '@/lib/reseau'
import { supabase } from '@/lib/supabase'
import type { PersonneReglages } from './regles'

export interface ChambreReglages {
  id: string
  numero: string
  etage: number | null
  type_id: string | null
  /** Faux : chambre retirée (gardée pour l'historique, pas affichée dans la liste). */
  active: boolean
}

export interface TypeChambre {
  id: string
  nom: string
}

interface Donnees {
  chambres: ChambreReglages[]
  types: TypeChambre[]
  personnes: PersonneReglages[]
}

export interface Reglages extends Donnees {
  /** Vrai jusqu'à la première lecture réussie. */
  chargement: boolean
  /** Vrai quand la dernière lecture a échoué (sert à ne pas afficher « Chargement… » sans fin). */
  echec: boolean
  /** Relit tout ; vrai quand une lecture lancée après l'appel est à l'écran (voir lecture-recente.ts). */
  recharger(): Promise<boolean>
}

const NOUVEL_ESSAI = 5_000
const REGROUPEMENT = 150
const RELECTURE_REGULIERE = 30_000

async function lireReglages(): Promise<Donnees> {
  const [c, t, p] = await Promise.all([
    supabase.from('chambres').select('id, numero, etage, type_id, active'),
    supabase.from('types_chambre').select('id, nom'),
    // Jamais select('*') sur `personnes` : seules ces colonnes sont permises (le code n'est jamais lisible).
    supabase.from('personnes').select('id, prenom, role, active'),
  ])
  const erreur = c.error ?? t.error ?? p.error
  if (erreur) throw new Error(erreur.message)
  return {
    chambres: c.data ?? [],
    types: (t.data ?? []).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
    personnes: p.data ?? [],
  }
}

export function useReglages(): Reglages {
  const { signaler } = useReseau()
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  const [echec, setEchec] = useState(false)
  const lecteur = useRef<Lecteur | null>(null)

  useEffect(() => {
    let actif = true
    let attente: ReturnType<typeof setTimeout> | undefined
    let nouvelEssai: ReturnType<typeof setTimeout> | undefined
    let secours: ReturnType<typeof setTimeout> | undefined

    const l = creerLecteur(
      async () => {
        try {
          const d = await lireReglages()
          if (actif) {
            signaler('lecture-reglages', true)
            setEchec(false)
          }
          return d
        } catch (e) {
          if (actif) {
            signaler('lecture-reglages', false)
            setEchec(true)
            clearTimeout(nouvelEssai)
            nouvelEssai = setTimeout(() => void l.relire(), NOUVEL_ESSAI)
          }
          throw e
        }
      },
      setDonnees,
    )
    lecteur.current = l

    const planifier = () => {
      clearTimeout(attente)
      attente = setTimeout(() => void l.relire(), REGROUPEMENT)
    }
    secours = setTimeout(() => void l.relire(), 3000)

    const canal = supabase
      .channel(`reglages-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'chambres' }, planifier)
    canal.subscribe((statut) => {
      if (!actif) return
      signaler('temps-reel-reglages', statut === 'SUBSCRIBED')
      if (statut === 'SUBSCRIBED') {
        clearTimeout(secours)
        planifier()
      }
    })

    // Types et personnes ne sont pas en temps réel : relecture régulière et au retour au premier plan.
    const reguliere = setInterval(() => {
      if (document.visibilityState === 'visible') planifier()
    }, RELECTURE_REGULIERE)
    const auPremierPlan = () => {
      if (document.visibilityState === 'visible') planifier()
    }
    document.addEventListener('visibilitychange', auPremierPlan)

    return () => {
      actif = false
      l.arreter()
      lecteur.current = null
      clearTimeout(attente)
      clearTimeout(nouvelEssai)
      clearTimeout(secours)
      clearInterval(reguliere)
      document.removeEventListener('visibilitychange', auPremierPlan)
      void supabase.removeChannel(canal)
      signaler('temps-reel-reglages', true)
      signaler('lecture-reglages', true)
    }
  }, [signaler])

  const recharger = useCallback(() => lecteur.current?.relire() ?? Promise.resolve(false), [])

  return {
    chambres: donnees?.chambres ?? [],
    types: donnees?.types ?? [],
    personnes: donnees?.personnes ?? [],
    chargement: donnees === null,
    echec,
    recharger,
  }
}
