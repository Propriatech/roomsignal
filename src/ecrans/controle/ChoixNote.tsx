'use client'
import { useRef } from 'react'
import { pluriel } from '@/lib/texte'

/**
 * 1 à 3 étoiles, en groupe de boutons radio (role="radiogroup") : un seul arrêt de tabulation,
 * flèches pour changer de note, comme des boutons radio du navigateur.
 */
export default function ChoixNote({ note, onChoisir, idTitre }: { note: number | null; onChoisir(n: number): void; /** id du titre « Note » */ idTitre: string }) {
  const groupe = useRef<HTMLDivElement>(null)
  const choisir = (n: number) => {
    onChoisir(n)
    groupe.current?.querySelector<HTMLElement>(`[data-note="${n}"]`)?.focus()
  }
  return (
    <div ref={groupe} role="radiogroup" aria-labelledby={idTitre} className="flex gap-3">
      {[1, 2, 3].map((v) => {
        const allumee = note !== null && v <= note
        return (
          <button
            key={v}
            type="button"
            role="radio"
            data-note={v}
            aria-checked={note === v}
            aria-label={pluriel(v, 'étoile', 'étoiles')}
            // Un seul arrêt : la note choisie, sinon la première étoile.
            tabIndex={note === v || (note === null && v === 1) ? 0 : -1}
            onClick={() => choisir(v)}
            onKeyDown={(ev) => {
              const pas = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : 0
              if (pas === 0) return
              ev.preventDefault()
              choisir(((v - 1 + pas + 3) % 3) + 1)
            }}
            className={`grid size-[72px] place-items-center rounded-md transition-colors motion-reduce:transition-none ${
              allumee ? 'bg-laiton-clair text-etoile shadow-[inset_0_0_0_2px_var(--color-etoile)]' : 'text-eteint shadow-[inset_0_0_0_2px_var(--color-trait)]'
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-11" fill={allumee ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
              <path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z" />
            </svg>
          </button>
        )
      })}
    </div>
  )
}
