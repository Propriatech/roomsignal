'use client'
// Session de l'appareil : qui est connecté, se connecter avec un code, se déconnecter.
// supabase-js garde la session dans localStorage : l'appareil reste connecté d'un jour à l'autre.
import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js'
import { useRouter } from 'next/navigation'
import { oublierPush } from './push'
import { uuid } from './uuid'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  avecLimite,
  DELAI_APPEL_MS,
  MESSAGE_SESSION,
  personneCourante,
  quandSessionPerdue,
  type Personne,
  type Role,
} from './actions'
import { effacerCode, surEvenementAuth } from './code-en-attente'
import { avisSurSortie, choisirPersonneGardee, decisionDemarrage } from './demarrage'
import { supabase } from './supabase'

/** Écran d'accueil de chaque rôle. */
export const ACCUEIL: Record<Role, string> = {
  employe: '/employe',
  controleuse: '/controle',
  direction: '/direction',
}

export type ResultatConnexion =
  | 'ok'
  | { erreur: 'code'; essaisRestants: number }
  | { erreur: 'bloque'; jusqua: string }
  | { erreur: 'reseau' }
  /** Le serveur a répondu mais la connexion n'a pas pu se faire (erreur 400/500, compte introuvable). */
  | { erreur: 'impossible' }

interface Session {
  personne: Personne | null
  chargement: boolean
  seConnecter(code: string): Promise<ResultatConnexion>
  /** Déconnecte cet appareil. `avis` : message à montrer sur l'écran de connexion (aucun par défaut). */
  seDeconnecter(avis?: string): Promise<void>
}

interface ContexteSession extends Session {
  /** Message à montrer sur l'écran de connexion (session perdue), ou null. */
  avis: string | null
  effacerAvis(): void
}

const Contexte = createContext<ContexteSession | null>(null)

// ───────── Petites mémoires de l'appareil (localStorage, toujours dans un try/catch) ─────────

const CLE_APPAREIL = 'roomsignal.appareil'
const CLE_PERSONNE = 'roomsignal.personne'

/** Identifiant de cet appareil (compte des essais de connexion). Créé une fois, gardé ensuite. */
function identifiantAppareil(): string {
  try {
    const connu = localStorage.getItem(CLE_APPAREIL)
    if (connu) return connu
    const neuf = uuid()
    localStorage.setItem(CLE_APPAREIL, neuf)
    return neuf
  } catch {
    // Stockage bloqué (navigation privée) : un identifiant pour cette visite seulement.
    return uuid()
  }
}

/** Dernière personne connue : sert quand le réseau manque à l'ouverture du site. */
function personneGardee(): Personne | null {
  try {
    const texte = localStorage.getItem(CLE_PERSONNE)
    return texte ? (JSON.parse(texte) as Personne) : null
  } catch {
    return null
  }
}

function garderPersonne(personne: Personne | null) {
  try {
    if (personne) localStorage.setItem(CLE_PERSONNE, JSON.stringify(personne))
    else localStorage.removeItem(CLE_PERSONNE)
  } catch {
    /* rien à faire : ce n'est qu'une commodité */
  }
}

// ───────── Fournisseur ─────────

export function FournisseurSession({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  const [personne, setPersonne] = useState<Personne | null>(null)
  const [chargement, setChargement] = useState(true)
  const [avis, setAvis] = useState<string | null>(null)

  // Lus dans le rappel des événements de session (voir avisSurSortie) : qui est connecté, et une déconnexion
  // est-elle en cours à la demande de cet onglet ?
  const personneConnue = useRef(false)
  const deconnexionVoulue = useRef(0)

  const changerPersonne = useCallback((p: Personne | null) => {
    personneConnue.current = p !== null
    setPersonne(p)
    garderPersonne(p)
  }, [])

  /** Efface la session sur cet appareil seulement ('local' : les autres appareils de la personne restent connectés). */
  const deconnecterIci = useCallback(async () => {
    deconnexionVoulue.current++
    try {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
    } finally {
      deconnexionVoulue.current--
    }
  }, [])

  /** Déconnexion de cet appareil seulement, avec un message pour l'écran de connexion. */
  const perdreSession = useCallback(async () => {
    // Session déjà refusée par la base : on défait seulement l'abonnement aux alertes sur l'appareil.
    await oublierPush(false)
    await deconnecterIci()
    changerPersonne(null)
    effacerCode() // un code en attente d'être noté ne survit pas à la déconnexion
    setAvis(MESSAGE_SESSION)
    router.replace('/connexion')
  }, [changerPersonne, deconnecterIci, router])

  /**
   * Revérifie qui est connecté (retour du réseau, jeton renouvelé, connexion dans un autre onglet).
   * `siAbsente` : que faire si la base dit que la session ne correspond plus à personne.
   * Une lecture en échec ne change rien : on garde l'état actuel.
   */
  const reverifier = useCallback(
    async (siAbsente: 'perdre' | 'ignorer') => {
      const { data, error } = await supabase.auth.getSession()
      if (error || !data.session) return
      try {
        const p = await personneCourante()
        if (p) changerPersonne(p)
        else if (siAbsente === 'perdre') await perdreSession()
      } catch {
        /* lecture impossible pour l'instant : on réessaiera au prochain événement */
      }
    },
    [changerPersonne, perdreSession],
  )

  // Au démarrage : qui est connecté sur cet appareil ? (décision dans demarrage.ts, testée à part)
  useEffect(() => {
    let actif = true
    ;(async () => {
      const { data, error } = await supabase.auth.getSession()
      const idSession = data.session?.user.email?.split('@')[0]
      const decision = decisionDemarrage({
        sessionPresente: !!data.session,
        erreurSession: !!error,
        enLigne: navigator.onLine,
      })
      let garder = decision === 'garder'
      if (decision === 'sans-session') changerPersonne(null)
      if (decision === 'resoudre') {
        try {
          const p = await personneCourante()
          if (!actif) return
          if (p) changerPersonne(p)
          else await perdreSession() // lecture réussie sans ligne : code changé ou personne désactivée
        } catch {
          garder = true // réseau absent ou serveur en panne : surtout pas de déconnexion
        }
      }
      // On reprend la dernière personne connue ; la vérification se refera au retour du réseau.
      if (garder && actif) {
        const gardee = choisirPersonneGardee(personneGardee(), idSession)
        personneConnue.current = gardee !== null
        setPersonne(gardee)
      }
      if (actif) setChargement(false)
    })()
    return () => {
      actif = false
    }
  }, [changerPersonne, perdreSession])

  // L'écran de connexion est chargé d'avance : une déconnexion sans réseau peut encore l'afficher.
  useEffect(() => router.prefetch('/connexion'), [router])

  // Une action a constaté que la session ne vaut plus rien (voir actions.ts).
  useEffect(() => quandSessionPerdue(() => void perdreSession()), [perdreSession])

  // Événements de la session et du réseau.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((evenement) => {
      // supabase-js déconseille d'appeler Supabase directement dans ce rappel : on diffère avec setTimeout.
      // Un code en attente d'être noté est oublié à toute déconnexion, même venue d'un autre onglet.
      surEvenementAuth(evenement)
      if (evenement === 'SIGNED_OUT') {
        // Session effacée par supabase-js (renouvellement du jeton définitivement refusé) : même avis
        // qu'une session perdue, pour que l'écran de connexion dise pourquoi. Pas pour une déconnexion voulue ici.
        if (avisSurSortie({ evenement, voulueIci: deconnexionVoulue.current > 0, personneConnue: personneConnue.current })) {
          setAvis(MESSAGE_SESSION)
          effacerCode()
        }
        changerPersonne(null)
      }
      // Jeton renouvelé (souvent au retour du réseau) : on revérifie la personne.
      if (evenement === 'TOKEN_REFRESHED') setTimeout(() => void reverifier('perdre'), 0)
      // Connexion (ici ou dans un autre onglet) : seConnecter gère lui-même le cas « personne ne correspond ».
      if (evenement === 'SIGNED_IN') setTimeout(() => void reverifier('ignorer'), 0)
    })
    const auRetourDuReseau = () => void reverifier('perdre')
    window.addEventListener('online', auRetourDuReseau)
    return () => {
      data.subscription.unsubscribe()
      window.removeEventListener('online', auRetourDuReseau)
    }
  }, [changerPersonne, reverifier])

  const connecter = useCallback(
    async (code: string): Promise<ResultatConnexion> => {
      // 1. La fonction Edge vérifie le code et renvoie un ticket à usage unique.
      // Délai : une connexion qui ne répond pas devient « Pas de connexion » (FunctionsFetchError) au bout de 15 s.
      const r = await supabase.functions
        .invoke('connexion', { body: { code, appareil: identifiantAppareil() }, signal: AbortSignal.timeout(DELAI_APPEL_MS) })
        .catch(() => ({ data: null, error: new FunctionsFetchError(null) }))
      if (r.error) {
        if (r.error instanceof FunctionsHttpError) {
          const reponse = r.error.context as Response
          const json = (await reponse.json().catch(() => ({}))) as { essais_restants?: number; jusqua?: string }
          if (reponse.status === 401) return { erreur: 'code', essaisRestants: json.essais_restants ?? 0 }
          if (reponse.status === 429 && json.jusqua) return { erreur: 'bloque', jusqua: json.jusqua }
          return { erreur: 'impossible' } // 400, 500… : le serveur a répondu, ce n'est pas le réseau
        }
        return { erreur: 'reseau' }
      }
      const tokenHash = (r.data as { token_hash?: string } | null)?.token_hash
      if (!tokenHash) return { erreur: 'impossible' }

      // 2. Le ticket est échangé contre une vraie session (gardée par supabase-js dans localStorage).
      const v = await avecLimite(supabase.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' }), DELAI_APPEL_MS).catch(
        () => null,
      )
      if (!v) return { erreur: 'reseau' }
      if (v.error) return { erreur: 'impossible' }

      // 3. On lit qui on est. En cas d'échec, on ne laisse pas une session ouverte derrière un message d'erreur.
      let p: Personne | null
      try {
        p = await personneCourante()
      } catch {
        await deconnecterIci()
        return { erreur: 'reseau' }
      }
      if (!p) {
        await deconnecterIci()
        return { erreur: 'impossible' }
      }
      changerPersonne(p)
      setAvis(null)
      return 'ok'
    },
    [changerPersonne, deconnecterIci],
  )

  const seConnecter = useCallback(
    async (code: string): Promise<ResultatConnexion> => {
      // Filet : une erreur que rien ne prévoit (navigateur ancien, stockage bloqué…) devient
      // « Connexion impossible » au lieu de laisser l'écran sur « Vérification… » sans fin.
      try {
        return await connecter(code)
      } catch {
        await deconnecterIci()
        return { erreur: 'impossible' }
      }
    },
    [connecter, deconnecterIci],
  )

  const seDeconnecter = useCallback(
    async (avisConnexion?: string) => {
      // Avant de fermer la session : cet appareil ne doit plus recevoir les alertes de la personne.
      await oublierPush(true)
      await deconnecterIci()
      changerPersonne(null)
      effacerCode()
      setAvis(avisConnexion ?? null)
      router.replace('/connexion')
    },
    [changerPersonne, deconnecterIci, router],
  )

  const valeur = useMemo<ContexteSession>(
    () => ({ personne, chargement, seConnecter, seDeconnecter, avis, effacerAvis: () => setAvis(null) }),
    [personne, chargement, seConnecter, seDeconnecter, avis],
  )
  return <Contexte.Provider value={valeur}>{children}</Contexte.Provider>
}

function useContexte(): ContexteSession {
  const c = useContext(Contexte)
  if (!c) throw new Error('useSession doit être utilisé sous <FournisseurSession>')
  return c
}

/** Qui est connecté, et comment se connecter ou se déconnecter. */
export function useSession(): Session {
  const { personne, chargement, seConnecter, seDeconnecter } = useContexte()
  return { personne, chargement, seConnecter, seDeconnecter }
}

/** Message laissé pour l'écran de connexion (par exemple « Votre code a changé… »). */
export function useAvisSession(): { avis: string | null; effacerAvis(): void } {
  const { avis, effacerAvis } = useContexte()
  return { avis, effacerAvis }
}
