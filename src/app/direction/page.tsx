'use client'
// Écran de la direction : quatre onglets. L'onglet courant est gardé dans l'adresse (?onglet=suivi…),
// pour qu'un rechargement reste sur le même onglet. Export statique : l'adresse est lue dans le navigateur
// (useSearchParams, qui demande une frontière Suspense).
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import Coquille from '@/composants/Coquille'
import GardeRole from '@/composants/GardeRole'
import Onglets, { idOnglet, idPanneau, type Onglet } from '@/composants/Onglets'
import Historique from '@/ecrans/direction/Historique'
import Preparer from '@/ecrans/direction/Preparer'
import Reglages from '@/ecrans/direction/Reglages'
import Suivi from '@/ecrans/direction/Suivi'
import type { Role } from '@/lib/actions'

const ROLES: Role[] = ['direction']

type CleOnglet = 'suivi' | 'preparer' | 'historique' | 'reglages'

const ONGLETS: Onglet<CleOnglet>[] = [
  { cle: 'suivi', libelle: 'Suivi', icone: 'liste' },
  { cle: 'preparer', libelle: 'Préparer la journée', icone: 'soleil' },
  { cle: 'historique', libelle: 'Historique', icone: 'horloge' },
  { cle: 'reglages', libelle: 'Réglages', icone: 'reglages' },
]

const ID = 'direction'

/** Contenu de chaque onglet. */
function Panneau({ cle }: { cle: CleOnglet }) {
  if (cle === 'suivi') return <Suivi />
  if (cle === 'preparer') return <Preparer />
  if (cle === 'reglages') return <Reglages />
  return <Historique />
}

function Direction() {
  const params = useSearchParams()
  const router = useRouter()
  const chemin = usePathname()
  const lu = params.get('onglet')
  const courant = ONGLETS.find((o) => o.cle === lu)?.cle ?? 'suivi' // valeur inconnue ou absente : « Suivi »

  // replace (pas push) : changer d'onglet n'ajoute pas une page à l'historique du bouton « retour ».
  const choisir = (cle: CleOnglet) => router.replace(`${chemin}?onglet=${cle}`, { scroll: false })

  return (
    <>
      <div className="mt-4">
        <Onglets onglets={ONGLETS} courant={courant} onChoisir={choisir} etiquette="Vue de la direction" idBase={ID} />
      </div>
      {/* Un panneau par onglet ; seul celui de l'onglet courant est rempli et visible. */}
      {ONGLETS.map((o) => (
        <div key={o.cle} role="tabpanel" id={idPanneau(ID, o.cle)} aria-labelledby={idOnglet(ID, o.cle)} hidden={o.cle !== courant}>
          {o.cle === courant && <Panneau cle={o.cle} />}
        </div>
      ))}
    </>
  )
}

export default function Page() {
  return (
    <GardeRole roles={ROLES}>
      {/* Titre de la coquille en simple texte : chaque onglet porte le seul <h1> de la page. */}
      <Coquille titre="Direction" largeur="large" titreEnTitre={false}>
        <Suspense fallback={<p className="mt-4 text-encre-2">Chargement…</p>}>
          <Direction />
        </Suspense>
      </Coquille>
    </GardeRole>
  )
}
