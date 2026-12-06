'use client'
// Section « Ajouter des chambres » : une seule ou toute une série d'un coup.
// La phrase sous les champs est calculée à chaque frappe par analyserSerie (regles.ts) : elle dit ce qui sera créé,
// ou pourquoi ce n'est pas possible. Le bouton reste désactivé tant qu'il n'y a rien de valable à créer.
import { useId, useState } from 'react'
import Icone from '@/composants/Icone'
import { useToast } from '@/composants/Toast'
import { Bouton, Champ } from '@/composants/ui'
import { creerChambres } from '@/lib/actions'
import { useReseau } from '@/lib/reseau'
import type { Lancer } from '../Reglages'
import type { ChambreReglages, TypeChambre } from './crochet'
import { analyserSerie, texteChambresCreees } from './regles'
import HorsLigne from './HorsLigne'
import { AIDE, LISTE, TITRE } from './styles'

interface Props {
  /** Chambres actives (leurs numéros sont « déjà pris »). */
  actives: ChambreReglages[]
  types: TypeChambre[]
  occupe: boolean
  lancer: Lancer
}

export default function SectionSerie({ actives, types, occupe, lancer }: Props) {
  const id = useId()
  const { enLigne } = useReseau()
  const afficher = useToast()
  const [nombre, setNombre] = useState('')
  const [premier, setPremier] = useState('')
  const [etage, setEtage] = useState('')
  const [typeChoisi, setTypeChoisi] = useState<string | null>(null)

  // Type choisi, ou le premier de la liste (aussi si le type choisi vient d'être supprimé).
  const type = types.find((t) => t.id === typeChoisi) ?? types[0] ?? null
  const analyse = analyserSerie({ nombre, premier, etage, type: type?.nom ?? null }, actives.map((c) => c.numero))

  async function creer(e: React.FormEvent) {
    e.preventDefault()
    const d = analyse.demande
    if (!d || !type) return
    const r = await lancer(`serie|${d.premier}`, {}, () => creerChambres(d.nombre, d.premier, d.etage, type.id))
    if (r?.ok) {
      afficher(texteChambresCreees(r.donnees), { duree: 6000 })
      // Formulaire vidé, type gardé (on crée souvent plusieurs étages du même type).
      setNombre('')
      setPremier('')
      setEtage('')
    }
  }

  return (
    <section aria-labelledby="reglages-serie">
      <h2 id="reglages-serie" className={TITRE}>
        Ajouter des chambres
      </h2>
      <p className={AIDE}>Une seule ou toute une série d’un coup. Les numéros se suivent à partir du premier.</p>
      <HorsLigne />
      <form onSubmit={(e) => void creer(e)} className="mt-3">
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] items-end gap-3 sm:grid-cols-[repeat(4,minmax(0,1fr))]">
          <Champ libelle="Combien de chambres" inputMode="numeric" className="w-full min-w-0" autoComplete="off" placeholder="12" value={nombre} onChange={(e) => setNombre(e.target.value)} aria-describedby={`${id}-apercu`} />
          <Champ libelle="Premier numéro" inputMode="numeric" className="w-full min-w-0" autoComplete="off" placeholder="501" value={premier} onChange={(e) => setPremier(e.target.value)} aria-describedby={`${id}-apercu ${id}-note`} />
          <Champ libelle="Étage (facultatif)" inputMode="numeric" className="w-full min-w-0" autoComplete="off" placeholder="5" value={etage} onChange={(e) => setEtage(e.target.value)} aria-describedby={`${id}-apercu`} />
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-type`} className="text-sm font-bold">
              Type
            </label>
            <select id={`${id}-type`} value={type?.id ?? ''} onChange={(e) => setTypeChoisi(e.target.value)} disabled={types.length === 0} className={LISTE}>
              {types.length === 0 && <option value="">Aucun type</option>}
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nom}
                </option>
              ))}
            </select>
          </div>
        </div>
        {/* Annoncée à chaque changement (aria-live) : la personne entend ce qui sera créé. */}
        <p id={`${id}-apercu`} aria-live="polite" className={`mt-3 text-md ${analyse.demande ? 'font-bold' : 'text-encre-2'}`}>
          {analyse.texte}
        </p>
        <p id={`${id}-note`} className="mt-1 text-sm text-encre-2">
          Les numéros sont comparés tels quels : « 0104 » et « 104 » seraient deux chambres. Les zéros devant le premier
          numéro sont donc retirés.
        </p>
        <div className="mt-3">
          <Bouton type="submit" action disabled={!analyse.demande || occupe || !enLigne}>
            <Icone nom="plus" />
            Créer les chambres
          </Bouton>
        </div>
      </form>
    </section>
  )
}
