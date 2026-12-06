// État d'une chambre en une ligne courte, avec son icône et sa couleur (charte : couleur = état).
import Icone from './Icone'

export type PropsStatut =
  | { etat: 'afaire' | 'reprise' | 'libre' }
  /** `heure` déjà mise en forme (« 10 h 12 »). */
  | { etat: 'client' | 'termine'; heure: string }
  /** `note` de 1 à 3 ; null : « Contrôlée » sans étoiles. */
  | { etat: 'controle'; note: number | null }

const base = 'inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap'

export default function Statut(props: PropsStatut) {
  switch (props.etat) {
    case 'afaire':
      return (
        <span className={`${base} text-encre-2`}>
          <Icone nom="cercle" className="size-[18px]" />À faire
        </span>
      )
    case 'reprise':
      return (
        <span className={`${base} text-rouge`}>
          <Icone nom="reprendre" className="size-[18px]" />À reprendre
        </span>
      )
    case 'client':
      return (
        <span className={`${base} text-laiton`}>
          <Icone nom="client" className="size-[18px]" />
          Client présent à {props.heure}
        </span>
      )
    case 'termine':
      return (
        <span className={`${base} text-bleu`}>
          <Icone nom="check" className="size-[18px]" />
          Terminée à {props.heure}
        </span>
      )
    case 'controle':
      return (
        <span className={`${base} text-vert`}>
          <Icone nom="valide" className="size-[18px]" />
          Contrôlée{props.note !== null && <Etoiles note={props.note} />}
        </span>
      )
    case 'libre':
      return <span className={`${base} text-encre-2`}>Pas de ménage aujourd’hui</span>
  }
}

/** 1 à 3 étoiles pleines sur 3, lues « 2 étoiles sur 3 ». */
export function Etoiles({ note }: { note: number }) {
  return (
    <span role="img" aria-label={`${note} ${note > 1 ? 'étoiles' : 'étoile'} sur 3`} className="inline-flex gap-px">
      {[1, 2, 3].map((v) => (
        <svg key={v} aria-hidden="true" viewBox="0 0 24 24" className={`size-4 ${v <= note ? 'text-etoile' : 'text-eteint'}`} fill="currentColor" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round">
          <path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z" />
        </svg>
      ))}
    </span>
  )
}
