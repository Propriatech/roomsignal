'use client'
// Lecture de la préparation d'un jour, tenue à jour en temps réel (direction seulement).
//
// Même principe que useJournee (src/lib/temps-reel.ts) : à chaque changement annoncé, on relit tout
// (`preparation_du_jour`, l'heure d'envoi du jour, les employées actives), plusieurs changements rapprochés
// ne coûtant qu'une lecture. Le canal écoute `preparation` (le brouillon, que seule la direction lit),
// `journees` (l'heure d'envoi) et `menages` (une chambre faite change la proposition et ses verrous).
// Il n'est ouvert que par cet onglet : l'employé et la contrôleuse ne s'abonnent à rien de plus.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { preparationDuJour, type LignePreparation } from '@/lib/actions'
import { creerLecteur, type Lecteur } from '@/lib/lecture-recente'
import { useReseau } from '@/lib/reseau'
import { supabase } from '@/lib/supabase'
import type { EtatFile, File } from './file'

/** Une personne qui peut recevoir des chambres (employée active). */
export interface Employe {
  id: string
  prenom: string
}

export interface Preparation {
  /** Une ligne par chambre active (ordre du serveur : étage puis numéro). */
  lignes: LignePreparation[]
  /** Heure du dernier envoi de ce jour, null s'il n'a jamais été envoyé. */
  envoyeeA: string | null
  /** Employées actives, rangées par prénom : ce sont les seules proposées dans la liste. */
  employes: Employe[]
  /** Tous les prénoms connus (personnes désactivées comprises), pour afficher une ligne ancienne. */
  prenoms: Map<string, string>
  /** Vrai jusqu'à la première lecture réussie. */
  chargement: boolean
  /** Relit tout ; vrai quand une lecture lancée après l'appel est à l'écran (voir lecture-recente.ts). */
  recharger(): Promise<boolean>
}

interface Donnees {
  lignes: LignePreparation[]
  envoyeeA: string | null
  employes: Employe[]
  prenoms: Map<string, string>
}

const NOUVEL_ESSAI = 5_000
const REGROUPEMENT = 150

/** Lit la préparation du jour en une fois. Lève une erreur si une lecture échoue. */
async function lirePreparation(jour: string): Promise<Donnees> {
  const [p, j, g] = await Promise.all([
    preparationDuJour(jour),
    supabase.from('journees').select('envoyee_a').eq('jour', jour).maybeSingle(),
    // Jamais select('*') sur `personnes` : seules ces colonnes sont permises.
    supabase.from('personnes').select('id, prenom, role, active'),
  ])
  if (!p.ok) throw new Error(p.message)
  const erreur = j.error ?? g.error
  if (erreur) throw new Error(erreur.message)
  const personnes = g.data ?? []
  return {
    lignes: p.donnees,
    envoyeeA: j.data?.envoyee_a ?? null,
    employes: personnes
      .filter((x) => x.active && x.role === 'employe')
      .map((x) => ({ id: x.id, prenom: x.prenom }))
      .sort((a, b) => a.prenom.localeCompare(b.prenom, 'fr')),
    prenoms: new Map(personnes.map((x) => [x.id, x.prenom])),
  }
}

/** La préparation du jour `jour` (null : on attend le jour de l'hôtel, rien n'est lu). */
export function usePreparation(jour: string | null): Preparation {
  const { signaler } = useReseau()
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  const lecteur = useRef<Lecteur | null>(null)

  useEffect(() => {
    if (!jour) return
    let actif = true
    let attente: ReturnType<typeof setTimeout> | undefined
    let nouvelEssai: ReturnType<typeof setTimeout> | undefined
    let secours: ReturnType<typeof setTimeout> | undefined

    // Lecteur commun (la plus récente lecture gagne) ; un échec prévient le bandeau et réessaie dans 5 s.
    const l = creerLecteur(
      async () => {
        try {
          const d = await lirePreparation(jour)
          if (actif) signaler('lecture-preparation', true)
          return d
        } catch (e) {
          if (actif) {
            signaler('lecture-preparation', false)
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

    setDonnees(null) // autre jour : on n'affiche pas la préparation du jour d'avant
    secours = setTimeout(() => void l.relire(), 3000)

    // Pas de filtre par jour sur le canal : un changement d'un autre jour coûte une relecture, rien de plus.
    const canal = supabase
      .channel(`preparation-${jour}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'preparation' }, planifier)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'journees' }, planifier)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menages' }, planifier)
    canal.subscribe((statut) => {
      if (!actif) return
      signaler('temps-reel-preparation', statut === 'SUBSCRIBED')
      if (statut === 'SUBSCRIBED') {
        clearTimeout(secours)
        planifier()
      }
    })

    return () => {
      actif = false
      l.arreter()
      lecteur.current = null
      clearTimeout(attente)
      clearTimeout(nouvelEssai)
      clearTimeout(secours)
      void supabase.removeChannel(canal)
      signaler('temps-reel-preparation', true)
      signaler('lecture-preparation', true)
    }
  }, [jour, signaler])

  const recharger = useCallback(() => lecteur.current?.relire() ?? Promise.resolve(false), [])

  return {
    lignes: donnees?.lignes ?? [],
    envoyeeA: donnees?.envoyeeA ?? null,
    employes: donnees?.employes ?? [],
    prenoms: donnees?.prenoms ?? new Map(),
    chargement: donnees === null,
    recharger,
  }
}

/** L'état de la file d'attente (changements en cours, occupée ou non), relu à chaque changement. */
export function useFile<V>(file: File<V>): EtatFile<V> {
  // Même valeur pour le rendu statique : la file est vide au moment de la construction.
  return useSyncExternalStore(file.abonner, file.etat, file.etat)
}
