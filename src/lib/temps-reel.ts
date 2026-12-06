'use client'
// Données de la journée, tenues à jour en temps réel.
//
// Principe (simple et juste plutôt que malin) : à chaque changement annoncé par Supabase Realtime,
// on relit TOUTE la journée. Plusieurs changements rapprochés ne coûtent qu'une lecture (attente de 150 ms).
// Les règles de lecture de la base (RLS) décident de ce que chacun reçoit : un employé ne voit que ses chambres.
import { useCallback, useEffect, useRef, useState } from 'react'
import { aujourdHui } from './actions'
import { FUSEAU_PAR_DEFAUT } from './jour'
import { creerLecteur, type Lecteur } from './lecture-recente'
import type { MenageEcran, Signalement } from './ordre'
import { useReseau } from './reseau'
import { supabase } from './supabase'

export { ordonner, type MenageEcran, type Signalement } from './ordre'

/** Réglages utiles aux écrans de la journée. */
export interface ReglagesJournee {
  fuseau: string
  motifs_signalement: string[]
  /** Commentaires rapides proposés à la contrôleuse. */
  commentaires_controle: string[]
}

/** Une chambre de l'hôtel (table `chambres`), pour les écrans qui montrent aussi les chambres sans ménage. */
export interface ChambreJournee {
  id: string
  numero: string
  etage: number | null
  /** Nom du type (« Double »), null sans type. */
  type_chambre: string | null
  /** Faux : chambre retirée (gardée pour l'historique). */
  active: boolean
}

/** Une ligne du journal d'activité (table `activite`, lisible par la direction seulement). */
export interface LigneActivite {
  id: string
  cree_a: string
  texte: string
}

/** Options de useJournee. */
export interface OptionsJournee {
  /**
   * Lire aussi le journal d'activité du jour (les `ACTIVITE_MAX` plus récentes, la plus récente d'abord)
   * et l'écouter en temps réel. Pour la direction seulement : les autres rôles n'y ont pas droit,
   * leur canal ne s'y abonne donc pas.
   */
  activite?: boolean
}

/** Nombre de lignes d'activité lues au plus. */
export const ACTIVITE_MAX = 30

const MINUTE = 60_000
const NOUVEL_ESSAI = 5_000 // après une lecture en échec
const REGROUPEMENT = 150 // ms : une rafale de changements → une seule lecture

// ───────── Jour de l'hôtel ─────────

/**
 * Le jour de l'hôtel (AAAA-MM-JJ, dans son fuseau), demandé au serveur, jamais à l'horloge de l'appareil.
 * Redemandé chaque minute, au retour de l'onglet au premier plan et au retour du réseau.
 * null tant que le serveur n'a pas encore répondu une première fois.
 */
export function useJourCourant(): string | null {
  const { signaler } = useReseau()
  const [jour, setJour] = useState<string | null>(null)

  useEffect(() => {
    let actif = true
    let minuterie: ReturnType<typeof setTimeout> | undefined
    let derniere = 0 // numéro de la dernière demande : une réponse plus ancienne ne remplace pas une plus récente

    const verifier = async () => {
      clearTimeout(minuterie)
      const numero = ++derniere
      const r = await aujourdHui()
      if (!actif || numero !== derniere) return
      // Échec : on garde le jour connu, le bandeau « Pas de connexion » le dit, et on réessaie plus vite.
      signaler('jour', r.ok)
      if (r.ok) setJour(r.donnees)
      minuterie = setTimeout(() => void verifier(), r.ok ? MINUTE : NOUVEL_ESSAI)
    }
    const auPremierPlan = () => {
      if (document.visibilityState === 'visible') void verifier()
    }

    void verifier()
    document.addEventListener('visibilitychange', auPremierPlan)
    window.addEventListener('online', auPremierPlan)
    return () => {
      actif = false
      clearTimeout(minuterie)
      document.removeEventListener('visibilitychange', auPremierPlan)
      window.removeEventListener('online', auPremierPlan)
      signaler('jour', true)
    }
  }, [signaler])

  return jour
}

// ───────── Journée ─────────

export interface Journee {
  /** Lignes du jour lisibles par la personne connectée, dans l'ordre de la vue (colonne `rang`). */
  menages: MenageEcran[]
  /** Signalements du jour lisibles par la personne connectée, du plus ancien au plus récent. */
  signalements: Signalement[]
  /** Fuseau et motifs de signalement de l'hôtel (null avant la première lecture réussie). */
  reglages: ReglagesJournee | null
  /** Toutes les chambres de l'hôtel, retirées comprises (champ `active`). */
  chambres: ChambreJournee[]
  /** Journal d'activité du jour, le plus récent d'abord (vide sans l'option `activite`). */
  activite: LigneActivite[]
  /** Vrai jusqu'à la première lecture réussie. */
  chargement: boolean
  /**
   * Relit tout. Vrai quand une lecture lancée APRÈS cet appel est appliquée (l'écran montre alors l'état
   * d'après l'appel) ; faux si aucune n'a pu l'être (réseau, ou jour changé entre-temps).
   */
  recharger(): Promise<boolean>
}

const COLONNES_MENAGES =
  'id, jour, chambre_id, personne_id, type, statut, priorite, termine_a, controle_a, note, commentaire, reprise_motif, reprise_a, client_present_a, rang'

interface Donnees {
  menages: MenageEcran[]
  signalements: Signalement[]
  reglages: ReglagesJournee
  chambres: ChambreJournee[]
  activite: LigneActivite[]
}

/**
 * Tables écoutées par le canal de la journée. `notifications` : quand la direction réattribue une chambre,
 * l'ancienne employée ne reçoit aucun événement de cette ligne (Supabase Realtime vérifie les règles de lecture
 * sur la NOUVELLE ligne, qui n'est plus à elle) ; mais l'envoi la prévient toujours par une notification, que ses
 * règles de lecture lui laissent voir : on relit alors sa liste et la chambre disparaît. Pour la contrôleuse et la
 * direction, une notification coûte une relecture de plus, rien d'autre.
 */
export function tablesJournee(avecActivite: boolean): string[] {
  const tables = ['menages', 'signalements', 'chambres', 'notifications']
  // Journal d'activité : seulement si l'écran le demande (direction).
  return avecActivite ? [...tables, 'activite'] : tables
}

/** Lit la journée en une fois. Lève une erreur si une lecture échoue. */
async function lireJournee(jour: string, avecActivite: boolean): Promise<Donnees> {
  const [m, c, t, s, r, a] = await Promise.all([
    supabase.from('menages_ordonnes').select(COLONNES_MENAGES).eq('jour', jour).order('personne_id').order('rang'),
    supabase.from('chambres').select('id, numero, etage, type_id, active'),
    supabase.from('types_chambre').select('id, nom'),
    supabase
      .from('signalements')
      .select('id, chambre_id, personne_id, motifs, detail, photo_chemin, cree_a')
      .eq('jour', jour)
      .order('cree_a'),
    supabase.from('reglages').select('fuseau, motifs_signalement, commentaires_controle').maybeSingle(),
    avecActivite
      ? supabase
          .from('activite')
          .select('id, cree_a, texte')
          .eq('jour', jour)
          .order('cree_a', { ascending: false })
          .limit(ACTIVITE_MAX)
      : Promise.resolve({ data: [] as LigneActivite[], error: null }),
  ])
  const erreur = m.error ?? c.error ?? t.error ?? s.error ?? r.error ?? a.error
  if (erreur) throw new Error(erreur.message)

  const types = new Map((t.data ?? []).map((x) => [x.id, x.nom]))
  const chambres = new Map((c.data ?? []).map((x) => [x.id, x]))

  const menages: MenageEcran[] = []
  for (const l of m.data ?? []) {
    // Les colonnes d'une vue sont typées « peut-être null » : on écarte une ligne incomplète au lieu de forcer le type.
    const chambre = l.chambre_id ? chambres.get(l.chambre_id) : undefined
    if (!l.id || !l.jour || !l.personne_id || !l.type || !l.statut || l.priorite === null || !chambre) continue
    menages.push({
      id: l.id,
      jour: l.jour,
      chambre_id: chambre.id,
      numero: chambre.numero,
      etage: chambre.etage,
      type_chambre: chambre.type_id ? (types.get(chambre.type_id) ?? null) : null,
      personne_id: l.personne_id,
      type: l.type,
      statut: l.statut,
      priorite: l.priorite,
      termine_a: l.termine_a,
      controle_a: l.controle_a,
      note: l.note,
      commentaire: l.commentaire,
      reprise_motif: l.reprise_motif,
      reprise_a: l.reprise_a,
      client_present_a: l.client_present_a,
    })
  }

  return {
    menages,
    signalements: s.data ?? [],
    // Sans ligne de réglages (base neuve), valeurs par défaut de la base.
    reglages: r.data ?? { fuseau: FUSEAU_PAR_DEFAUT, motifs_signalement: [], commentaires_controle: [] },
    chambres: (c.data ?? []).map((x) => ({
      id: x.id,
      numero: x.numero,
      etage: x.etage,
      type_chambre: x.type_id ? (types.get(x.type_id) ?? null) : null,
      active: x.active,
    })),
    activite: a.data ?? [],
  }
}

/**
 * La journée `jour` (donné par useJourCourant), lue puis tenue à jour en temps réel.
 * Un seul canal par écran : changements des tables de `tablesJournee` (notifications comprises, voir plus haut).
 * À chaque changement, et à chaque (re)connexion du canal, tout est relu.
 * L'état du canal alimente le bandeau « Pas de connexion » (source 'temps-reel').
 * `jour` null : rien n'est lu (on attend le jour de l'hôtel).
 */
export function useJournee(jour: string | null, options: OptionsJournee = {}): Journee {
  const avecActivite = options.activite === true
  const { signaler } = useReseau()
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  // Lecteur du jour en cours (voir lecture-recente.ts), utilisé par recharger().
  const lecteur = useRef<Lecteur | null>(null)

  useEffect(() => {
    if (!jour) return
    let actif = true
    let attente: ReturnType<typeof setTimeout> | undefined
    let nouvelEssai: ReturnType<typeof setTimeout> | undefined
    let secours: ReturnType<typeof setTimeout> | undefined

    // La plus récente lecture gagne ; une lecture en échec prévient le bandeau et réessaie dans 5 s.
    const l = creerLecteur(
      async () => {
        try {
          const d = await lireJournee(jour, avecActivite)
          if (actif) signaler('lecture-journee', true)
          return d
        } catch (e) {
          if (actif) {
            signaler('lecture-journee', false)
            clearTimeout(nouvelEssai)
            nouvelEssai = setTimeout(() => void l.relire(), NOUVEL_ESSAI)
          }
          throw e
        }
      },
      setDonnees,
    )
    lecteur.current = l

    // Plusieurs changements dans les 150 ms → une seule lecture.
    const planifier = () => {
      clearTimeout(attente)
      attente = setTimeout(() => void l.relire(), REGROUPEMENT)
    }

    setDonnees(null) // nouveau jour : on n'affiche pas les chambres de la veille

    // Première lecture : dès que le canal est branché (aucun changement ne peut alors être manqué).
    // Si le canal tarde (3 s), on lit quand même : l'écran ne reste pas vide.
    secours = setTimeout(() => void l.relire(), 3000)

    // Nom unique : deux écrans (ou un rechargement rapide) n'ouvrent jamais le même canal.
    const canal = supabase.channel(`journee-${jour}-${Math.random().toString(36).slice(2)}`)
    for (const table of tablesJournee(avecActivite)) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table }, planifier)
    }
    canal.subscribe((statut) => {
        if (!actif) return // canal en cours de fermeture : son « CLOSED » ne compte pas
        signaler('temps-reel', statut === 'SUBSCRIBED')
        // Connexion ou reconnexion : des changements ont pu être manqués → tout relire.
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
      signaler('temps-reel', true)
      signaler('lecture-journee', true)
    }
  }, [jour, signaler, avecActivite])

  const recharger = useCallback(() => lecteur.current?.relire() ?? Promise.resolve(false), [])

  return {
    menages: donnees?.menages ?? [],
    signalements: donnees?.signalements ?? [],
    reglages: donnees?.reglages ?? null,
    chambres: donnees?.chambres ?? [],
    activite: donnees?.activite ?? [],
    chargement: donnees === null,
    recharger,
  }
}
