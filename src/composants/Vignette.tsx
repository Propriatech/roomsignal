'use client'
// Vignette de la photo d'un signalement (64 × 48 px, comme la maquette). Un appui l'agrandit (Visionneuse).
// Le lien signé n'est demandé que quand la vignette arrive à l'écran (IntersectionObserver), et une seule fois
// par photo grâce au cache de lienPhoto(). Pendant ce temps : un fond neutre ; en cas d'échec : « Photo indisponible ».
import { useEffect, useRef, useState } from 'react'
import { lienPhoto } from '@/lib/photo'
import Visionneuse from './Visionneuse'

export interface PropsVignette {
  /** signalements.photo_chemin */
  chemin: string
  /** Numéro de la chambre (nom du bouton, titre de la photo agrandie). */
  numero: string
  className?: string
}

type Etat = { etape: 'attente' } | { etape: 'pret'; lien: string } | { etape: 'erreur' }

export default function Vignette({ chemin, numero, className = '' }: PropsVignette) {
  const cadre = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [etat, setEtat] = useState<Etat>({ etape: 'attente' })
  const [agrandie, setAgrandie] = useState(false)

  // Visible à l'écran ? (sans IntersectionObserver : tout de suite)
  useEffect(() => {
    const el = cadre.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const obs = new IntersectionObserver((entrees) => {
      if (entrees.some((e) => e.isIntersecting)) {
        setVisible(true)
        obs.disconnect()
      }
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let actif = true
    setEtat({ etape: 'attente' })
    void lienPhoto(chemin).then((lien) => {
      if (actif) setEtat(lien ? { etape: 'pret', lien } : { etape: 'erreur' })
    })
    return () => {
      actif = false
    }
  }, [chemin, visible])

  const taille = 'inline-flex h-12 w-16 flex-none overflow-hidden rounded-sm shadow-[inset_0_0_0_1px_var(--color-trait)]'

  if (etat.etape === 'erreur') {
    return (
      <span ref={cadre} className={`${taille} items-center justify-center bg-fond px-1 text-center text-xs leading-tight text-encre-2 ${className}`}>
        Photo indisponible
      </span>
    )
  }
  if (etat.etape === 'attente') {
    return <span ref={cadre} aria-label="Chargement de la photo" role="img" className={`${taille} bg-fond motion-safe:animate-pulse ${className}`} />
  }
  return (
    <>
      <button
        type="button"
        aria-label={`Agrandir la photo, chambre ${numero}`}
        onClick={() => setAgrandie(true)}
        className={`${taille} bg-fond ${className}`}
      >
        {/* <img> simple : lien signé temporaire. alt vide : le bouton porte déjà le nom. */}
        <img src={etat.lien} alt="" className="size-full object-cover" onError={() => setEtat({ etape: 'erreur' })} />
      </button>
      {agrandie && <Visionneuse lien={etat.lien} numero={numero} onFermer={() => setAgrandie(false)} />}
    </>
  )
}
