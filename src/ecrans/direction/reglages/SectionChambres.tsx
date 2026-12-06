'use client'
// Section « Chambres » : les chambres actives par étage. Toucher une chambre ouvre, juste sous son étage,
// une petite fiche pour changer son type ou la retirer (avec confirmation dans la page, jamais window.confirm).
import { useEffect, useRef, useState } from 'react'
import { useToast } from '@/composants/Toast'
import { Bouton } from '@/composants/ui'
import { modifierChambre, retirerChambre } from '@/lib/actions'
import { grouperParEtage } from '@/lib/etages'
import { useReseau } from '@/lib/reseau'
import type { Lancer } from '../Reglages'
import type { ChambreReglages, TypeChambre } from './crochet'
import HorsLigne from './HorsLigne'
import { texteNombreChambres } from './regles'
import { AIDE, CARTE, COMPTE, LISTE, TITRE } from './styles'

interface Props {
  /** Chambres actives seulement. */
  chambres: ChambreReglages[]
  types: TypeChambre[]
  occupe: boolean
  lancer: Lancer
}

export default function SectionChambres({ chambres, types, occupe, lancer }: Props) {
  const [choisie, setChoisie] = useState<string | null>(null)
  const titre = useRef<HTMLHeadingElement>(null)
  // Retrait refusé : la chambre (retirée en optimiste, donc sa fiche démontée) revient ; le focus va alors sur
  // son bouton « Retirer la chambre », posé par la fiche une fois remontée.
  const [focusRetirer, setFocusRetirer] = useState<string | null>(null)
  const nomType = new Map(types.map((t) => [t.id, t.nom]))
  const groupes = grouperParEtage(chambres)

  return (
    <section aria-labelledby="reglages-chambres">
      <h2 id="reglages-chambres" ref={titre} tabIndex={-1} className={TITRE}>
        Chambres <span className={COMPTE}>{chambres.length}</span>
      </h2>
      {chambres.length === 0 ? (
        <p className={AIDE}>Aucune chambre pour l’instant : ajoutez-en plus bas.</p>
      ) : (
        <p className={AIDE}>Touchez une chambre pour changer son type ou la retirer.</p>
      )}
      <HorsLigne />

      {groupes.map((g) => {
        const fiche = g.cases.find((c) => c.id === choisie)
        return (
          <div key={g.etage ?? 'autres'} className="mt-4">
            {g.titre && (
              <h3 className="text-xs font-extrabold tracking-wide text-encre-2 uppercase">
                {g.titre}{' '}
                <span className="ml-1.5 text-sm font-semibold tracking-normal normal-case">{texteNombreChambres(g.cases.length)}</span>
              </h3>
            )}
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {g.cases.map((c) => {
                const type = c.type_id ? (nomType.get(c.type_id) ?? null) : null
                const pressee = c.id === choisie
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      aria-pressed={pressee}
                      aria-label={`Chambre ${c.numero}, ${type ?? 'sans type'}`}
                      onClick={() => setChoisie(pressee ? null : c.id)}
                      className={`flex min-h-11 min-w-[62px] flex-col items-center justify-center rounded-sm px-2.5 py-1.5 text-sm font-bold tabular-nums ${
                        pressee ? 'bg-encre text-white' : 'bg-blanc shadow-[inset_0_0_0_1px_var(--color-trait)] hover:bg-fond'
                      }`}
                    >
                      {c.numero}
                      <small className={`text-xs font-semibold ${pressee ? 'text-white' : 'text-encre-2'}`}>{type ?? '—'}</small>
                    </button>
                  </li>
                )
              })}
            </ul>
            {fiche && (
              <FicheChambre
                key={fiche.id}
                chambre={fiche}
                types={types}
                occupe={occupe}
                lancer={lancer}
                onRetiree={() => {
                  setChoisie(null)
                  titre.current?.focus() // la fiche disparaît : le focus revient au titre de la section
                }}
                onRefus={() => setFocusRetirer(fiche.id)}
                focusRetirer={focusRetirer === fiche.id}
                onFocusPose={() => setFocusRetirer(null)}
              />
            )}
          </div>
        )
      })}
    </section>
  )
}

interface PropsFiche {
  chambre: ChambreReglages
  types: TypeChambre[]
  occupe: boolean
  lancer: Lancer
  onRetiree(): void
  /** Retrait refusé par le serveur. */
  onRefus(): void
  /** Vrai : poser le focus sur « Retirer la chambre » (après un refus), puis appeler onFocusPose. */
  focusRetirer: boolean
  onFocusPose(): void
}

function FicheChambre({ chambre, types, occupe, lancer, onRetiree, onRefus, focusRetirer, onFocusPose }: PropsFiche) {
  const { enLigne } = useReseau()
  const afficher = useToast()
  const [confirmer, setConfirmer] = useState(false)
  const idSelect = `type-chambre-${chambre.id}`
  const idRetirer = `retirer-${chambre.id}`

  useEffect(() => {
    if (!focusRetirer) return
    document.getElementById(idRetirer)?.focus()
    onFocusPose()
  }, [focusRetirer, idRetirer, onFocusPose])

  async function changerType(typeId: string) {
    // Optimiste : le nouveau type s'affiche tout de suite ; refus → retour arrière + message du serveur.
    const r = await lancer(chambre.id, { type_id: typeId }, () => modifierChambre(chambre.id, typeId))
    if (r?.ok) afficher(`Chambre ${chambre.numero} : type changé.`)
  }

  async function retirer() {
    // Optimiste : la chambre disparaît tout de suite ; refus (« déjà faite aujourd’hui ») → elle revient.
    const r = await lancer(chambre.id, { active: false }, () => retirerChambre(chambre.id))
    setConfirmer(false)
    if (r?.ok) {
      afficher(`Chambre ${chambre.numero} retirée.`)
      onRetiree()
    } else if (r) onRefus()
  }

  return (
    <div role="group" aria-label={`Chambre ${chambre.numero}`} className={`mt-2 flex flex-wrap items-center gap-2 px-3 py-2.5 ${CARTE}`}>
      <strong className="min-w-[110px]">Chambre {chambre.numero}</strong>
      {confirmer ? (
        <>
          <p role="alert" className="min-w-0 flex-1 basis-full text-sm font-bold sm:basis-auto">
            Retirer la chambre {chambre.numero} ? Elle disparaît des listes, l’historique est gardé.
          </p>
          {/* Focus sur « Garder » : le choix sans risque est sous le doigt. */}
          <Bouton variante="second" autoFocus onClick={() => setConfirmer(false)}>
            Garder
          </Bouton>
          <Bouton action disabled={occupe} onClick={() => void retirer()}>
            Oui, retirer
          </Bouton>
        </>
      ) : (
        <>
          <label htmlFor={idSelect} className="sr-only">
            Type de la chambre {chambre.numero}
          </label>
          <select
            id={idSelect}
            value={chambre.type_id ?? ''}
            disabled={!enLigne || occupe}
            onChange={(e) => e.target.value && void changerType(e.target.value)}
            className={`flex-1 ${LISTE}`}
          >
            {chambre.type_id === null && (
              <option value="" disabled>
                Sans type
              </option>
            )}
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nom}
              </option>
            ))}
          </select>
          <Bouton id={idRetirer} variante="second" action disabled={occupe} onClick={() => setConfirmer(true)}>
            Retirer la chambre
          </Bouton>
        </>
      )}
    </div>
  )
}
