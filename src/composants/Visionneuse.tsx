'use client'
// Photo agrandie, par-dessus tout l'écran (même par-dessus une feuille ouverte) : une fenêtre de dialogue.
// Accessibilité : role="dialog" + aria-modal, titre (masqué) relié par aria-labelledby, le focus va sur « Fermer »
// et y reste, Échap ou un appui à côté de la photo ferment, le focus revient à la vignette.
//
// Pourquoi l'écoute du clavier se fait « en capture » sur window : une Feuille ouverte dessous écoute aussi Échap
// et Tab sur document. En capture, la visionneuse reçoit la touche d'abord et l'arrête : Échap ferme la photo
// seulement, pas la feuille.
import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import Icone from './Icone'

export interface PropsVisionneuse {
  /** Lien signé de la photo (jamais mis dans l'adresse de la page). */
  lien: string
  /** Numéro de la chambre, pour le titre et le texte de remplacement. */
  numero: string
  onFermer(): void
}

export default function Visionneuse({ lien, numero, onFermer }: PropsVisionneuse) {
  const idTitre = useId()
  const fermerBouton = useRef<HTMLButtonElement>(null)
  const fermer = useRef(onFermer)
  useEffect(() => {
    fermer.current = onFermer
  }, [onFermer])

  useEffect(() => {
    const avant = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const defilement = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    fermerBouton.current?.focus()

    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape') fermer.current()
      else fermerBouton.current?.focus() // une seule commande : le focus reste sur « Fermer »
    }
    window.addEventListener('keydown', touche, true)
    return () => {
      window.removeEventListener('keydown', touche, true)
      document.body.style.overflow = defilement
      avant?.focus()
    }
  }, [])

  const titre = `Photo du signalement, chambre ${numero}`
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitre}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3.5 bg-scene-2/90 p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) fermer.current() // appui à côté de la photo
      }}
    >
      <h2 id={idTitre} className="sr-only">
        {titre}
      </h2>
      {/* <img> simple : lien signé temporaire, pas une image du site à optimiser. */}
      <img src={lien} alt={titre} className="max-h-[78dvh] max-w-full rounded-md bg-blanc object-contain" />
      <button
        ref={fermerBouton}
        type="button"
        onClick={() => fermer.current()}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-sm bg-blanc px-4 py-2 text-md font-bold hover:bg-fond"
      >
        <Icone nom="x" />
        Fermer
      </button>
    </div>,
    document.body,
  )
}
