'use client'
// Section « Types de chambre » : chaque type avec son nombre de chambres actives, ajout d'un type,
// suppression d'un type qu'aucune chambre active n'utilise. Le serveur peut encore refuser (type gardé par une
// chambre retirée, pour l'historique) : son message s'affiche alors.
import { useState } from 'react'
import Icone from '@/composants/Icone'
import { useToast } from '@/composants/Toast'
import { Bouton } from '@/composants/ui'
import { ajouterType, supprimerType } from '@/lib/actions'
import { useReseau } from '@/lib/reseau'
import type { Lancer } from '../Reglages'
import type { ChambreReglages, TypeChambre } from './crochet'
import { compterParType, validerNomType } from './regles'
import HorsLigne from './HorsLigne'
import { CARTE, COMPTE, SAISIE, TITRE } from './styles'

interface Props {
  /** Toutes les chambres, retirées comprises (seules les actives sont comptées). */
  chambres: ChambreReglages[]
  types: TypeChambre[]
  occupe: boolean
  lancer: Lancer
}

export default function SectionTypes({ chambres, types, occupe, lancer }: Props) {
  const { enLigne } = useReseau()
  const afficher = useToast()
  const [nom, setNom] = useState('')
  const parType = compterParType(chambres)
  const erreur = validerNomType(nom)
  // Le message « vide » n'est pas montré : le bouton désactivé suffit tant que rien n'est tapé.
  const erreurVisible = nom.trim() !== '' ? erreur : null

  async function ajouter(e: React.FormEvent) {
    e.preventDefault()
    if (erreur) return
    const propre = nom.trim()
    const r = await lancer(`type|ajout`, {}, () => ajouterType(propre))
    if (r?.ok) {
      afficher(`Type « ${propre} » ajouté.`)
      setNom('')
    }
  }

  async function supprimer(t: TypeChambre) {
    const r = await lancer(`type|${t.id}`, {}, () => supprimerType(t.id))
    if (r?.ok) afficher(`Type « ${t.nom} » supprimé.`)
  }

  return (
    <section aria-labelledby="reglages-types">
      <h2 id="reglages-types" className={TITRE}>
        Types de chambre <span className={COMPTE}>{types.length}</span>
      </h2>
      <HorsLigne />
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {types.map((t) => {
          const n = parType.get(t.id) ?? 0
          return (
            <li key={t.id} className={`flex min-h-11 items-center gap-2 py-1 pr-1 pl-3 text-sm font-bold ${CARTE}`}>
              {t.nom}
              <b className="text-encre-2 tabular-nums" aria-hidden="true">
                {n}
              </b>
              <span className="sr-only">
                , {n} {n > 1 ? 'chambres' : 'chambre'}
              </span>
              {n === 0 ? (
                <button
                  type="button"
                  aria-label={`Supprimer le type ${t.nom}`}
                  disabled={!enLigne || occupe}
                  onClick={() => void supprimer(t)}
                  className="inline-flex size-11 items-center justify-center rounded-sm text-rouge hover:bg-fond disabled:opacity-50"
                >
                  <Icone nom="x" className="size-4" />
                </button>
              ) : (
                <span className="w-2" aria-hidden="true" />
              )}
            </li>
          )
        })}
      </ul>
      <form onSubmit={(e) => void ajouter(e)} className="mt-3 flex flex-wrap gap-2">
        <label htmlFor="reglages-type-nom" className="sr-only">
          Nom du nouveau type
        </label>
        <input
          id="reglages-type-nom"
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          placeholder="Nouveau type, par exemple Luxe"
          autoComplete="off"
          aria-invalid={erreurVisible ? true : undefined}
          aria-describedby={erreurVisible ? 'reglages-type-erreur' : undefined}
          className={`flex-1 basis-56 ${SAISIE}`}
        />
        <Bouton type="submit" variante="second" action disabled={erreur !== null || occupe}>
          <Icone nom="plus" />
          Ajouter le type
        </Bouton>
        {erreurVisible && (
          <p id="reglages-type-erreur" role="alert" className="basis-full text-sm font-bold text-rouge">
            {erreurVisible}
          </p>
        )}
      </form>
    </section>
  )
}
