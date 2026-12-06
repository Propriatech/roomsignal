// Jauge d'avancement à deux couleurs : contrôlées (vert) puis terminées (bleu), le reste = à faire.

export interface PropsJauge {
  controlees: number
  terminees: number
  total: number
  className?: string
}

export default function Jauge({ controlees, terminees, total, className = '' }: PropsJauge) {
  const part = (n: number) => (total > 0 ? `${((n / total) * 100).toFixed(2)}%` : '0%')
  const afaire = Math.max(0, total - controlees - terminees)
  return (
    <div
      role="img"
      aria-label={`${controlees} contrôlées, ${terminees} terminées, ${afaire} à faire`}
      className={`flex h-2.5 gap-0.5 overflow-hidden rounded-[5px] bg-trait-doux ${className}`}
    >
      <span className="jauge-part bg-vert" style={{ width: part(controlees) }} />
      <span className="jauge-part bg-bleu" style={{ width: part(terminees) }} />
    </div>
  )
}
