'use client'
// Saisie du code à 6 chiffres : six cases à l'écran, un seul vrai champ dessous.
// Le vrai champ (transparent, posé sur les cases) reçoit le clavier, le collage et les lecteurs d'écran ;
// les cases ne font que montrer où l'on en est.
import { forwardRef, useState } from 'react'

export interface PropsChampCode {
  valeur: string
  onChange(valeur: string): void
  libelle: string
  desactive?: boolean
  /** id de l'élément qui décrit l'erreur, relié au champ pour les lecteurs d'écran. */
  idErreur?: string
}

const ChampCode = forwardRef<HTMLInputElement, PropsChampCode>(function ChampCode(
  { valeur, onChange, libelle, desactive = false, idErreur },
  ref,
) {
  const [focus, setFocus] = useState(false)
  return (
    <div className="grid gap-2">
      <label htmlFor="code" className="text-center text-md font-bold">
        {libelle}
      </label>
      <div className="relative mx-auto">
        <div aria-hidden="true" className="flex gap-2">
          {Array.from({ length: 6 }, (_, i) => {
            const remplie = i < valeur.length
            const courante = focus && i === Math.min(valeur.length, 5)
            return (
              <span
                key={i}
                className={`grid h-14 w-11 place-items-center rounded-sm bg-blanc text-xl font-extrabold sm:h-16 sm:w-12 ${
                  courante
                    ? 'shadow-[inset_0_0_0_3px_var(--color-focus)]'
                    : remplie
                      ? 'shadow-[inset_0_0_0_2px_var(--color-encre)]'
                      : 'shadow-[inset_0_0_0_1px_var(--color-encre-3)]'
                }`}
              >
                {remplie ? '•' : ''}
              </span>
            )
          })}
        </div>
        <input
          ref={ref}
          id="code"
          name="code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          maxLength={6}
          disabled={desactive}
          aria-invalid={idErreur ? true : undefined}
          aria-describedby={idErreur}
          value={valeur}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          // Transparent mais présent : texte à 17 px pour que l'iPhone ne zoome pas.
          className="absolute inset-0 h-full w-full cursor-text text-md opacity-0"
        />
      </div>
    </div>
  )
})

export default ChampCode
