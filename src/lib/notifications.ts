'use client'
// Notifications de la cloche, tenues à jour en temps réel.
//
// Règle importante : la liste, le compteur et les petits messages viennent TOUJOURS de `mes_notifications()`,
// jamais du contenu des événements temps réel. Pourquoi : la direction a le droit de lire toute la table
// `notifications` (y compris celles des employés), donc son canal reçoit TOUTES les lignes de l'hôtel.
// Un événement ne sert qu'à dire « quelque chose a changé » : on relit alors la cloche (attente de 300 ms
// pour qu'une rafale d'événements ne coûte qu'une lecture). La base, elle, ne renvoie que ce qui est adressé
// à la personne connectée.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/composants/Toast'
import { marquerLues as marquerLuesServeur, mesNotifications, type LigneNotification } from './actions'
import { aAnnoncer, texteAnnonce } from './cloche'
import { fuseauHotel } from './fuseau'
import { FUSEAU_PAR_DEFAUT } from './jour'
import { creerLecteur, type Lecteur } from './lecture-recente'
import { useReseau } from './reseau'
import { useSession } from './session'
import { supabase } from './supabase'

export type { LigneNotification } from './actions'

const REGROUPEMENT = 300 // ms : une rafale d'événements → une seule lecture
const NOUVEL_ESSAI = 5_000 // après une lecture en échec

export interface Notifications {
  /** Les 30 dernières notifications adressées à soi (hier et aujourd'hui), la plus récente d'abord. */
  liste: LigneNotification[]
  /** Nombre de non lues dans `liste`. */
  nonLues: number
  /** Fuseau de l'hôtel, pour l'heure des notifications. */
  fuseau: string
  /** Vrai jusqu'à la première lecture réussie. */
  chargement: boolean
  /**
   * Marque lu côté serveur tout ce qui a été créé jusqu'à `jusquA` (la plus récente affichée ; null : tout),
   * puis relit. Faux si l'appel a échoué (réseau).
   */
  marquerLues(jusquA?: string | null): Promise<boolean>
  /** Relit la cloche. */
  recharger(): Promise<boolean>
}

interface Donnees {
  liste: LigneNotification[]
  fuseau: string
}

async function lire(): Promise<Donnees> {
  // Le fuseau n'est lu qu'une fois par page (fuseau.ts) ; seule la liste est relue à chaque fois.
  const [n, fuseau] = await Promise.all([mesNotifications(30), fuseauHotel()])
  if (!n.ok) throw new Error(n.message)
  return { liste: n.donnees, fuseau }
}

export function useNotifications(): Notifications {
  const { personne } = useSession()
  const moi = personne?.id ?? null
  const { signaler } = useReseau()
  const afficherToast = useToast()
  const [donnees, setDonnees] = useState<Donnees | null>(null)
  const lecteur = useRef<Lecteur | null>(null)
  // Id de la lecture précédente (null avant la première) : sert à repérer ce qui vient d'arriver.
  const precedents = useRef<ReadonlySet<string> | null>(null)

  useEffect(() => {
    if (!moi) return
    let actif = true
    let attente: ReturnType<typeof setTimeout> | undefined
    let nouvelEssai: ReturnType<typeof setTimeout> | undefined
    precedents.current = null
    setDonnees(null)

    const l = creerLecteur(
      async () => {
        try {
          const d = await lire()
          if (actif) signaler('lecture-notifications', true)
          return d
        } catch (e) {
          if (actif) {
            // Échec : on garde la liste déjà lue (la cloche s'ouvre toujours), on prévient le bandeau, on réessaie.
            signaler('lecture-notifications', false)
            clearTimeout(nouvelEssai)
            nouvelEssai = setTimeout(() => void l.relire(), NOUVEL_ESSAI)
          }
          throw e
        }
      },
      (d) => {
        const nouvelles = aAnnoncer(precedents.current, d.liste)
        precedents.current = new Set(d.liste.map((x) => x.id))
        setDonnees(d)
        // Un seul message : la plus récente (liste triée de la plus récente à la plus ancienne), « (+N autres) ».
        const texte = texteAnnonce(nouvelles)
        if (texte) afficherToast(texte, { duree: 6000 })
      },
    )
    lecteur.current = l

    const planifier = () => {
      clearTimeout(attente)
      attente = setTimeout(() => void l.relire(), REGROUPEMENT)
    }
    // Première lecture tout de suite, sans attendre le canal : la cloche est juste dès l'ouverture de l'écran.
    void l.relire()

    // Nom unique : deux écrans (ou un rechargement rapide) n'ouvrent jamais le même canal.
    const canal = supabase
      .channel(`notifications-${moi}-${Math.random().toString(36).slice(2)}`)
      // Le contenu de l'événement est ignoré exprès (voir l'en-tête du fichier).
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, planifier)
      .subscribe((statut) => {
        if (!actif) return // canal en cours de fermeture : son « CLOSED » ne compte pas
        signaler('notifications', statut === 'SUBSCRIBED')
        // Connexion ou reconnexion : des notifications ont pu être manquées → relire.
        if (statut === 'SUBSCRIBED') planifier()
      })

    // Retour au premier plan ou du réseau : relire (une notification lue sur un autre appareil, par exemple).
    const auPremierPlan = () => {
      if (document.visibilityState === 'visible') planifier()
    }
    document.addEventListener('visibilitychange', auPremierPlan)
    window.addEventListener('online', auPremierPlan)

    return () => {
      actif = false
      l.arreter()
      lecteur.current = null
      clearTimeout(attente)
      clearTimeout(nouvelEssai)
      document.removeEventListener('visibilitychange', auPremierPlan)
      window.removeEventListener('online', auPremierPlan)
      void supabase.removeChannel(canal)
      signaler('notifications', true)
      signaler('lecture-notifications', true)
    }
  }, [moi, signaler, afficherToast])

  const recharger = useCallback(() => lecteur.current?.relire() ?? Promise.resolve(false), [])

  const marquerLues = useCallback(async (jusquA: string | null = null) => {
    const r = await marquerLuesServeur(jusquA)
    if (!r.ok) return false
    await recharger()
    return true
  }, [recharger])

  const liste = donnees?.liste ?? []
  return {
    liste,
    nonLues: liste.filter((x) => !x.lue).length,
    fuseau: donnees?.fuseau ?? FUSEAU_PAR_DEFAUT,
    chargement: donnees === null,
    marquerLues,
    recharger,
  }
}
