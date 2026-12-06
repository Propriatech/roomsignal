'use client'
// Petits messages en bas de l'écran (« Chambre 101 terminée », avec un bouton « Annuler » au besoin).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ETAT_VIDE, recevoir, terminer, type EtatToast } from '@/lib/file-toast'

export interface OptionsToast {
  /** Bouton dans le message, par exemple { libelle: 'Annuler', faire: () => … }. */
  action?: { libelle: string; faire: () => void }
  /** Durée d'affichage en millisecondes (4 s par défaut). */
  duree?: number
}

interface MessageToast extends OptionsToast {
  id: number
  texte: string
}

const Contexte = createContext<(texte: string, options?: OptionsToast) => void>(() => {})

export function FournisseurToast({ children }: { children: React.ReactNode }) {
  // Un message à l'écran et une place d'attente (règle dans lib/file-toast.ts).
  const [etat, setEtat] = useState<EtatToast<MessageToast>>(ETAT_VIDE)
  const compteur = useRef(0)
  const message = etat.affiche

  const afficher = useCallback((texte: string, options: OptionsToast = {}) => {
    const id = ++compteur.current
    setEtat((e) => recevoir(e, { id, texte, ...options }))
  }, [])

  // Fin du message à l'écran (seulement s'il est toujours celui-là) : celui qui attend prend sa place.
  const finir = useCallback((id: number) => {
    setEtat((e) => (e.affiche?.id === id ? terminer(e) : e))
  }, [])

  // Chaque message affiché a sa propre minuterie, lancée quand il arrive à l'écran (un message en attente
  // n'use pas son temps). Le démontage annule la minuterie ; l'état, attente comprise, disparaît avec le fournisseur.
  useEffect(() => {
    if (!message) return
    const minuterie = setTimeout(() => finir(message.id), message.duree ?? 4000)
    return () => clearTimeout(minuterie)
  }, [message, finir])

  const valeur = useMemo(() => afficher, [afficher])
  return (
    <Contexte.Provider value={valeur}>
      {children}
      {/* La zone existe toujours : un lecteur d'écran annonce chaque nouveau message.
          --hauteur-pied : hauteur d'une barre d'action fixée en bas de l'écran (écran employé), pour ne pas la cacher. */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 z-50 mx-auto max-w-[440px]"
        style={{ bottom: 'calc(20px + var(--hauteur-pied, 0px))' }}
      >
        {message && (
          <div
            key={message.id}
            className="toast-entree pointer-events-auto flex items-center gap-3 rounded-md bg-encre px-4 py-3.5 text-sm text-white shadow-carte"
          >
            <p className="flex-1">{message.texte}</p>
            {message.action && <BoutonToast action={message.action} fermer={() => finir(message.id)} />}
          </div>
        )}
      </div>
    </Contexte.Provider>
  )
}

function BoutonToast({ action, fermer }: { action: NonNullable<OptionsToast['action']>; fermer(): void }) {
  return (
    <button
      type="button"
      className="-my-1.5 -mr-1.5 min-h-11 rounded-sm px-2 font-bold text-bleu-clair"
      onClick={() => {
        action.faire()
        fermer()
      }}
    >
      {action.libelle}
    </button>
  )
}

/** Renvoie `afficher(texte, options?)`. */
export function useToast() {
  return useContext(Contexte)
}
