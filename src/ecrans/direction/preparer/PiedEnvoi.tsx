'use client'
// Pied fixe de « Préparer la journée » : où en est la liste, « Annuler » (avec confirmation au-delà de 3 lignes)
// et « Envoyer aux équipes (n) ». Sa hauteur est réservée sous la liste et sous les messages (toasts).
import { useEffect, useRef, useState } from 'react'
import { Bouton } from '@/composants/ui'

export interface PropsPiedEnvoi {
  /** Texte d'état (textePied), ou « Enregistrement… » pendant que la file se vide. */
  etat: string
  /** Lignes en attente : le nombre affiché sur le bouton. */
  enAttente: number
  /** Vrai : « Annuler les N changements ? » est affiché à la place des boutons habituels. */
  confirmer: boolean
  /** Vrai pendant un enregistrement, un envoi ou une annulation : Envoyer et Annuler attendent. */
  occupe: boolean
  onAnnuler(): void
  onGarder(): void
  onEnvoyer(): void
}

export default function PiedEnvoi({ etat, enAttente, confirmer, occupe, onAnnuler, onGarder, onEnvoyer }: PropsPiedEnvoi) {
  const pied = useRef<HTMLDivElement>(null)
  const [hauteur, setHauteur] = useState(0)
  useEffect(() => {
    const el = pied.current
    if (!el) return
    const mesurer = () => setHauteur(el.offsetHeight)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    document.documentElement.style.setProperty('--hauteur-pied', `${hauteur}px`)
    return () => {
      document.documentElement.style.removeProperty('--hauteur-pied')
    }
  }, [hauteur])

  return (
    <>
      {/* Place réservée sous la liste : le pied fixe ne cache jamais la dernière ligne. */}
      <div aria-hidden="true" style={{ height: hauteur }} />
      {/* Pas de <footer> : dans <main>, son nom serait ignoré ; un groupe nommé l'est bien. */}
      <div ref={pied} role="group" aria-label="Envoi de la liste" className="fixed inset-x-0 bottom-0 z-30 bg-fond shadow-[0_-1px_0_var(--color-trait)]">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-end gap-2.5 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] md:px-8">
          <p aria-live="polite" className="min-w-0 flex-1 basis-full text-sm text-encre-2 sm:basis-auto">
            {confirmer ? <b className="text-encre">Annuler les {enAttente} changements ? Rien n’a été envoyé.</b> : etat}
          </p>
          {confirmer ? (
            <>
              <Bouton variante="second" onClick={onGarder}>
                Garder
              </Bouton>
              <Bouton action disabled={occupe} onClick={onAnnuler}>
                Oui, annuler
              </Bouton>
            </>
          ) : (
            <>
              {enAttente > 0 && (
                <Bouton variante="second" action disabled={occupe} onClick={onAnnuler}>
                  Annuler
                </Bouton>
              )}
              <Bouton action disabled={occupe || enAttente === 0} onClick={onEnvoyer}>
                Envoyer aux équipes{enAttente > 0 ? ` (${enAttente})` : ''}
              </Bouton>
            </>
          )}
        </div>
      </div>
    </>
  )
}
