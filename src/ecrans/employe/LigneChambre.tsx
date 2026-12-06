'use client'
// Une ligne de la liste de l'employé : étiquette, « Chambre 110 », Départ / Recouche, type, état, motif, signalements.
import Etiquette from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import Statut from '@/composants/Statut'
import { statutDe } from '@/lib/etat-menage'
import { heure } from '@/lib/jour'
import { aReprendre, type MenageEcran, type Signalement } from '@/lib/ordre'

/** Texte d'un signalement, comme la maquette : « Ampoule, Fuite. Détail ». Photo seule : « Photo ». */
export const texteSignalement = (s: Signalement) =>
  [s.motifs.join(', '), s.detail].filter(Boolean).join('. ') || (s.photo_chemin ? 'Photo' : '')

export interface PropsLigne {
  menage: MenageEcran
  /** Signalements du jour de l'employé sur cette chambre. */
  signalements: Signalement[]
  fuseau: string
  /** Chambre à faire sélectionnée (celle du bouton « Terminé »). */
  choisie: boolean
  /** Absent pour une chambre faite : la ligne n'est alors pas un bouton. */
  onChoisir?: () => void
}

export default function LigneChambre({ menage: m, signalements, fuseau, choisie, onChoisir }: PropsLigne) {
  const reprise = aReprendre(m)
  const dedans = (
    <>
      <Etiquette numero={m.numero} etat={m.statut} />
      <span className="flex min-w-0 flex-col items-start gap-[3px] text-left">
        <strong className="flex flex-wrap items-center gap-x-1 gap-y-0.5 text-lg leading-tight font-bold">
          Chambre {m.numero}
          {m.type === 'depart' ? (
            <span className="ml-1 rounded-[6px] bg-encre px-2 py-0.5 text-xs font-extrabold tracking-[.03em] text-white uppercase">Départ</span>
          ) : (
            <span className="ml-1 rounded-[6px] px-2 py-0.5 text-xs font-extrabold tracking-[.03em] text-encre-2 uppercase shadow-[inset_0_0_0_1.5px_var(--color-encre-3)]">
              Recouche
            </span>
          )}
        </strong>
        {m.type_chambre && (
          <span className="rounded-[6px] bg-fond px-2 py-0.5 text-xs font-bold text-encre-2 shadow-[inset_0_0_0_1px_var(--color-trait)]">
            {m.type_chambre}
          </span>
        )}
        <Statut {...statutDe(m, fuseau)} />
        {reprise && (
          <span className="text-sm font-semibold text-rouge">
            Contrôle {m.reprise_a ? `de ${heure(m.reprise_a, fuseau)} ` : ''}: {m.reprise_motif}
          </span>
        )}
        {signalements.length > 0 && (
          <span className="inline-flex items-center gap-[5px] text-sm font-bold text-laiton">
            <Icone nom="alerte" className="size-4" />
            {signalements.map(texteSignalement).join(', ')}
          </span>
        )}
      </span>
    </>
  )

  const cadre = 'flex min-h-[76px] w-full items-center gap-3.5 rounded-md px-3.5 py-3 transition-[box-shadow,background]'

  if (!onChoisir) {
    return <div className={`${cadre} shadow-[inset_0_0_0_1px_var(--color-trait)]`}>{dedans}</div>
  }
  const contour = choisie
    ? 'shadow-[inset_0_0_0_3px_var(--color-encre)]'
    : reprise
      ? 'shadow-[inset_0_0_0_2px_var(--color-rouge)]'
      : 'shadow-[inset_0_0_0_1px_var(--color-trait)]'
  return (
    // aria-current : la ligne choisie est « la chambre en cours » (celle du bouton « Terminé »).
    <button type="button" aria-current={choisie ? 'true' : undefined} onClick={onChoisir} className={`${cadre} bg-blanc ${contour}`}>
      {dedans}
    </button>
  )
}
