// Petites icônes au trait (reprises de la maquette). Décoratives : le texte voisin dit la même chose.

const TRACES = {
  check: <path d="M20 6 9 17l-5-5" />,
  valide: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 2.8 2.8L16.5 9.5" />
    </>
  ),
  cercle: <circle cx="12" cy="12" r="8" />,
  etoile: <path d="M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.35L12 17.36l-5.7 3 1.09-6.35-4.62-4.5 6.38-.93z" />,
  gauche: <path d="m15 18-6-6 6-6" />,
  droite: <path d="m9 18 6-6-6-6" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  horloge: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  alerte: (
    <>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  reprendre: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </>
  ),
  client: (
    <>
      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </>
  ),
  // Onglets et liste de la direction.
  liste: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  soleil: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  reglages: <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  haut: <path d="M12 19V5M5 12l7-7 7 7" />,
  bas: <path d="M12 5v14M19 12l-7 7-7-7" />,
  // Six points de la poignée de glisser-déposer (petits cercles au trait épais = points pleins).
  poignee: (
    <>
      <circle cx="9" cy="6" r="0.8" />
      <circle cx="15" cy="6" r="0.8" />
      <circle cx="9" cy="12" r="0.8" />
      <circle cx="15" cy="12" r="0.8" />
      <circle cx="9" cy="18" r="0.8" />
      <circle cx="15" cy="18" r="0.8" />
    </>
  ),
} as const

export type NomIcone = keyof typeof TRACES

export default function Icone({ nom, className = 'size-5', epaisseur = 2.2 }: { nom: NomIcone; className?: string; epaisseur?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={epaisseur}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`flex-none ${className}`}
    >
      {TRACES[nom]}
    </svg>
  )
}
