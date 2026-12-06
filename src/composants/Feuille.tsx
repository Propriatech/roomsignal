'use client'
// Feuille qui monte du bas de l'écran (sur téléphone) ou panneau centré (écran large) : une fenêtre de dialogue.
// Accessibilité : role="dialog" + aria-modal, titre relié par aria-labelledby, le focus reste dedans (Tab boucle),
// Échap ou le voile ferment, et le focus revient à l'élément qui l'a ouverte.
// Le parent l'affiche ou non : {ouverte && <Feuille …/>}.
import { useEffect, useRef } from 'react'
import Icone from './Icone'

export interface PropsFeuille {
  /** id du titre (h2) placé dans `children`, lu à l'ouverture. */
  idTitre: string
  onFermer(): void
  /** Texte du bouton de retour en haut (« Mes chambres »). */
  retour: string
  children: React.ReactNode
  /** Zone fixe du bas (bouton d'envoi). */
  pied?: React.ReactNode
}

const FOCALISABLES = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function Feuille({ idTitre, onFermer, retour, children, pied }: PropsFeuille) {
  const panneau = useRef<HTMLElement>(null)
  // Gardée dans une référence : l'effet ci-dessous ne tourne qu'à l'ouverture et à la fermeture.
  const fermer = useRef(onFermer)
  useEffect(() => {
    fermer.current = onFermer
  }, [onFermer])

  useEffect(() => {
    const avant = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const defilement = document.body.style.overflow
    document.body.style.overflow = 'hidden' // la page derrière ne défile plus
    panneau.current?.querySelector<HTMLElement>(FOCALISABLES)?.focus()

    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        fermer.current()
        return
      }
      if (e.key !== 'Tab' || !panneau.current) return
      // Piège à focus : de la dernière commande on revient à la première, et inversement.
      const liste = [...panneau.current.querySelectorAll<HTMLElement>(FOCALISABLES)]
      const premier = liste[0]
      const dernier = liste[liste.length - 1]
      if (!premier || !dernier) return
      const dedans = panneau.current.contains(document.activeElement)
      if (e.shiftKey && (document.activeElement === premier || !dedans)) {
        e.preventDefault()
        dernier.focus()
      } else if (!e.shiftKey && (document.activeElement === dernier || !dedans)) {
        e.preventDefault()
        premier.focus()
      }
    }
    document.addEventListener('keydown', touche)
    return () => {
      document.removeEventListener('keydown', touche)
      document.body.style.overflow = defilement
      avant?.focus()
    }
  }, [])

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center md:items-center">
      {/* Voile : un appui dessus ferme la feuille (le bouton « retour » fait la même chose au clavier). */}
      <div aria-hidden="true" className="feuille-voile absolute inset-0 bg-scene-2/45" onClick={() => fermer.current()} />
      <section
        ref={panneau}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitre}
        className="feuille-entree relative flex max-h-[calc(100dvh-10px)] w-full max-w-[720px] flex-col rounded-t-lg bg-fond shadow-carte md:max-h-[90dvh] md:rounded-lg"
      >
        <div className="flex-none px-2 pt-2">
          <button
            type="button"
            onClick={() => fermer.current()}
            className="inline-flex min-h-11 items-center gap-1 rounded-sm py-2 pr-3 pl-1.5 text-md font-bold hover:bg-blanc"
          >
            <Icone nom="gauche" className="size-5" epaisseur={2.4} />
            {retour}
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        {pied && <div className="flex-none px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-trait)]">{pied}</div>}
      </section>
    </div>
  )
}
