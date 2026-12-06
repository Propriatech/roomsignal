'use client'
// Éléments d'interface partagés par tous les écrans : boutons et champs dans le style de la maquette.
import { forwardRef, useId } from 'react'
import { useReseau } from '@/lib/reseau'

type Variante = 'principal' | 'second' | 'lien'

const STYLES: Record<Variante, string> = {
  // Bouton plein (encre) : l'action principale de l'écran.
  principal:
    'min-h-12 px-[18px] bg-encre text-white hover:bg-encre-survol disabled:bg-encre-3 disabled:cursor-not-allowed text-md',
  // Bouton blanc à contour : action secondaire.
  second:
    'min-h-12 px-[18px] bg-blanc shadow-[inset_0_0_0_1px_var(--color-encre-3)] hover:bg-fond disabled:opacity-50 disabled:cursor-not-allowed text-md',
  // Bouton discret, comme un lien.
  lien: 'min-h-11 px-2.5 text-sm hover:bg-fond disabled:opacity-50',
}

export interface PropsBouton extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante
  /** Bouton qui écrit dans la base : désactivé tout seul quand le réseau manque. */
  action?: boolean
}

/** Bouton du site. `action` le désactive hors connexion. */
export function Bouton({ variante = 'principal', action = false, disabled, className = '', type = 'button', ...reste }: PropsBouton) {
  const { enLigne } = useReseau()
  return (
    <button
      type={type}
      disabled={disabled || (action && !enLigne)}
      className={`inline-flex items-center justify-center gap-2 rounded-sm py-2.5 font-bold whitespace-nowrap ${STYLES[variante]} ${className}`}
      {...reste}
    />
  )
}

export interface PropsChamp extends React.InputHTMLAttributes<HTMLInputElement> {
  libelle: string
  /** Petite aide sous le libellé. */
  aide?: string
}

/** Champ de saisie avec son libellé (toujours visible, jamais un simple texte indicatif). */
export const Champ = forwardRef<HTMLInputElement, PropsChamp>(function Champ(
  { libelle, aide, className = '', 'aria-describedby': decritPar, ...reste },
  ref,
) {
  const id = useId()
  // L'aide et un éventuel message d'erreur décrivent tous deux le champ.
  const description = [aide ? `${id}-aide` : null, decritPar].filter(Boolean).join(' ') || undefined
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {libelle}
      </label>
      {aide && (
        <p id={`${id}-aide`} className="-mt-1 text-sm text-encre-2">
          {aide}
        </p>
      )}
      <input
        ref={ref}
        id={id}
        aria-describedby={description}
        className={`min-h-12 rounded-sm border border-encre-3 bg-blanc px-3 text-md ${className}`}
        {...reste}
      />
    </div>
  )
})

/** Écran d'attente discret (session en cours de lecture). */
export function Chargement() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <h1 className="sr-only">Chargement</h1>
      <p className="text-encre-2" role="status">
        Chargement…
      </p>
    </main>
  )
}
