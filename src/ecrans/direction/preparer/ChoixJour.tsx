'use client'
// Choix du jour à préparer : « Aujourd’hui », « Demain », « Autre date » (ce dernier ouvre un champ date,
// borné d'aujourd'hui à aujourd'hui + 60 jours, comme le serveur). Absent de la maquette : demandé par Martin.
import { useId, useState } from 'react'
import { decaler } from '@/lib/jour'
import { JOURS_MAX, jourValide } from './regles'

export interface PropsChoixJour {
  /** Jour affiché (AAAA-MM-JJ). */
  jour: string
  /** Jour de l'hôtel, donné par le serveur. */
  aujourdhui: string
  /** Vrai pendant un enregistrement : on ne change pas de jour tant que la file n'est pas vide. */
  bloque: boolean
  onChoisir(jour: string): void
}

const BOUTON = 'min-h-11 rounded-sm px-3.5 text-sm font-bold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50'
const choisi = (oui: boolean) => (oui ? 'bg-blanc text-encre shadow-[0_1px_2px_rgba(23,40,58,.14)]' : 'text-encre-2 hover:text-encre')

export default function ChoixJour({ jour, aujourdhui, bloque, onChoisir }: PropsChoixJour) {
  const demain = decaler(aujourdhui, 1)
  const autreJour = jour !== aujourdhui && jour !== demain
  // Le champ date reste ouvert après un choix, et s'ouvre seul si l'adresse mène à un autre jour.
  const [ouvert, setOuvert] = useState(autreJour)
  const idChamp = useId()

  // La date n'est appliquée qu'en quittant le champ ou avec Entrée : pas à chaque chiffre tapé.
  // Une date hors des bornes (ou incomplète) est ignorée : le jour affiché ne change pas.
  const appliquer = (champ: HTMLInputElement) => {
    const j = jourValide(champ.value, aujourdhui)
    if (!j) champ.value = jour // valeur refusée : le champ revient au jour affiché
    else if (j !== jour) onChoisir(j)
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="group" aria-label="Jour à préparer" className="inline-flex gap-0.5 rounded-md bg-trait-doux p-[3px]">
        <button
          type="button"
          disabled={bloque}
          aria-pressed={jour === aujourdhui && !ouvert}
          className={`${BOUTON} ${choisi(jour === aujourdhui && !ouvert)}`}
          onClick={() => {
            setOuvert(false)
            onChoisir(aujourdhui)
          }}
        >
          Aujourd’hui
        </button>
        <button
          type="button"
          disabled={bloque}
          aria-pressed={jour === demain && !ouvert}
          className={`${BOUTON} ${choisi(jour === demain && !ouvert)}`}
          onClick={() => {
            setOuvert(false)
            onChoisir(demain)
          }}
        >
          Demain
        </button>
        <button
          type="button"
          disabled={bloque}
          aria-pressed={ouvert}
          aria-expanded={ouvert}
          aria-controls={idChamp}
          className={`${BOUTON} ${choisi(ouvert)}`}
          onClick={() => setOuvert(true)}
        >
          Autre date
        </button>
      </div>
      {ouvert && (
        <label className="flex items-center gap-2 text-sm font-bold">
          Date
          <input
            // Champ non contrôlé, remis au jour affiché quand celui-ci change (clé).
            key={jour}
            id={idChamp}
            type="date"
            min={aujourdhui}
            max={decaler(aujourdhui, JOURS_MAX)}
            defaultValue={jour}
            disabled={bloque}
            onBlur={(ev) => appliquer(ev.currentTarget)}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter') appliquer(ev.currentTarget)
            }}
            className="min-h-11 rounded-sm border border-encre-3 bg-blanc px-3 text-md font-normal disabled:opacity-50"
          />
        </label>
      )}
    </div>
  )
}
