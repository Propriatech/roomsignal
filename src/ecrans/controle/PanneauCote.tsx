'use client'
// Panneau de droite sur ordinateur : même contenu que la feuille du téléphone, sans voile ni piège à focus
// (la page reste utilisable). Une seule région, nommée par le titre (h2 id="titre-fiche") placé dans `children`.
import { useEffect, useRef } from 'react'
import Icone from '@/composants/Icone'

export default function PanneauCote({ onFermer, pied, children }: { onFermer(): void; pied: React.ReactNode; children: React.ReactNode }) {
  const fermer = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    fermer.current?.focus({ preventScroll: true })
  }, [])
  return (
    <section role="region" aria-labelledby="titre-fiche" className="flex min-h-0 flex-1 flex-col">
      <div className="flex-none px-2 pt-2">
        <button
          ref={fermer}
          type="button"
          onClick={onFermer}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm py-2 pr-3 pl-1.5 text-md font-bold hover:bg-fond"
        >
          <Icone nom="x" className="size-5" epaisseur={2.4} />
          Fermer la fiche
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      <div className="flex-none px-4 pt-3 pb-4 shadow-[0_-1px_0_var(--color-trait)]">{pied}</div>
    </section>
  )
}

