'use client'
// Barre d'onglets accessible (motif « tabs » de l'ARIA) :
//  - role="tablist" / "tab" ; le panneau correspondant porte role="tabpanel" (voir idPanneau) ;
//  - un seul arrêt de tabulation (l'onglet courant), flèches gauche/droite, Début et Fin pour passer d'un onglet à l'autre ;
//  - sur téléphone, la barre défile horizontalement et l'onglet courant reste visible.
import { useEffect, useRef } from 'react'
import Icone, { type NomIcone } from './Icone'

export interface Onglet<C extends string> {
  cle: C
  libelle: string
  icone: NomIcone
}

export interface PropsOnglets<C extends string> {
  onglets: Onglet<C>[]
  courant: C
  onChoisir(cle: C): void
  /** Nom de la barre pour les lecteurs d'écran (« Vue de la direction »). */
  etiquette: string
  /** Préfixe des id : un même écran peut avoir deux barres. */
  idBase: string
}

/** id de l'onglet `cle` (pour aria-labelledby du panneau). */
export const idOnglet = (idBase: string, cle: string) => `${idBase}-onglet-${cle}`
/** id du panneau de l'onglet `cle` (à poser sur le role="tabpanel"). */
export const idPanneau = (idBase: string, cle: string) => `${idBase}-panneau-${cle}`

export default function Onglets<C extends string>({ onglets, courant, onChoisir, etiquette, idBase }: PropsOnglets<C>) {
  const barre = useRef<HTMLDivElement>(null)

  // L'onglet courant reste visible quand la barre défile (téléphone).
  useEffect(() => {
    barre.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [courant])

  // Flèches : l'onglet voisin est choisi et reçoit le focus (activation automatique, les panneaux sont légers).
  const auClavier = (e: React.KeyboardEvent, i: number) => {
    const n = onglets.length
    const cible = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key]
    if (cible === undefined) return
    e.preventDefault()
    onChoisir(onglets[cible].cle)
    document.getElementById(idOnglet(idBase, onglets[cible].cle))?.focus()
  }

  return (
    <div
      ref={barre}
      role="tablist"
      aria-label={etiquette}
      className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-md bg-trait-doux p-[3px]"
    >
      {onglets.map((o, i) => {
        const choisi = o.cle === courant
        return (
          <button
            key={o.cle}
            id={idOnglet(idBase, o.cle)}
            type="button"
            role="tab"
            aria-selected={choisi}
            aria-controls={idPanneau(idBase, o.cle)}
            tabIndex={choisi ? 0 : -1}
            onClick={() => onChoisir(o.cle)}
            onKeyDown={(e) => auClavier(e, i)}
            className={`flex min-h-11 flex-none items-center gap-2 rounded-sm px-3.5 py-2 text-sm font-bold whitespace-nowrap ${
              choisi ? 'bg-blanc text-encre shadow-[0_1px_2px_rgba(23,40,58,.14)]' : 'text-encre-2 hover:text-encre'
            }`}
          >
            <Icone nom={o.icone} className="size-[18px]" />
            {o.libelle}
          </button>
        )
      })}
    </div>
  )
}
