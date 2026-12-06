'use client'
// Une clé du tableau : la chambre, sa couleur d'état, une icône d'état, le trait « départ » et la pastille « signalement ».
// C'est un bouton : son nom accessible dit tout en mots (« Chambre 104, terminée à 10 h 12, à contrôler »).
import Icone, { type NomIcone } from '@/composants/Icone'
import { etatMenage, type EtatMenage } from '@/lib/etat-menage'
import type { MenageEcran } from '@/lib/ordre'
import { libelleCle } from './regles'

const ICONES: Record<EtatMenage, NomIcone | null> = {
  libre: null,
  afaire: 'cercle',
  client: 'client',
  reprise: 'reprendre',
  termine: 'check',
  controle: 'valide',
}
// Couleur de l'icône quand la clé est blanche (à faire) : rouge pour la reprise, laiton pour le client présent.
const COULEUR_ICONE: Partial<Record<EtatMenage, string>> = { reprise: 'text-rouge', client: 'text-laiton' }

export interface PropsCleChambre {
  chambreId: string
  numero: string
  /** Ligne du jour, null : pas de ménage aujourd'hui. */
  menage: MenageEcran | null
  nbSignalements: number
  fuseau: string
  /** Estompée par le filtre (reste utilisable). */
  estompee: boolean
  /** La fiche de cette chambre est ouverte. */
  ouverte: boolean
  onOuvrir(): void
}

export default function CleChambre({ chambreId, numero, menage, nbSignalements, fuseau, estompee, ouverte, onOuvrir }: PropsCleChambre) {
  const etat = etatMenage(menage)
  const icone = ICONES[etat]
  return (
    <button
      type="button"
      data-chambre={chambreId}
      aria-label={libelleCle(numero, menage, nbSignalements, fuseau)}
      aria-expanded={ouverte}
      onClick={onOuvrir}
      className={`relative block w-full min-h-11 rounded-sm transition-[opacity,transform] duration-200 active:scale-[.96] motion-reduce:transition-none ${
        estompee ? 'opacity-25' : ''
      } ${ouverte ? 'outline-3 outline-offset-3 outline-encre' : ''}`}
    >
      <span aria-hidden="true" className={`cle cle-${etat}${menage?.type === 'depart' ? ' cle-depart' : ''}`}>
        <span className="cle-num">{numero}</span>
        {icone ? <Icone nom={icone} className={`size-4 ${COULEUR_ICONE[etat] ?? ''}`} epaisseur={2.6} /> : <span className="h-4" />}
      </span>
      {nbSignalements > 0 && (
        <i aria-hidden="true" className="absolute -top-0.5 right-0 z-[1] size-3.5 rounded-full bg-etoile shadow-[0_0_0_2px_var(--color-fond)]" />
      )}
    </button>
  )
}
