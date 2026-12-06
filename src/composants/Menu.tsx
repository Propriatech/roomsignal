'use client'
// Menu de l'en-tête : « Écran de contrôle » / « Écran de direction » pour la direction, et « Se déconnecter ».
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useSession } from '@/lib/session'

export default function Menu() {
  const { personne, seDeconnecter } = useSession()
  const [ouvert, setOuvert] = useState(false)
  const zone = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const chemin = usePathname()

  // À l'ouverture, le focus va sur la première entrée du menu.
  useEffect(() => {
    if (ouvert) zone.current?.querySelector<HTMLElement>('nav a, nav button')?.focus()
  }, [ouvert])

  // Fermer avec Échap ou par un clic ailleurs.
  useEffect(() => {
    if (!ouvert) return
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOuvert(false)
        bouton.current?.focus()
      }
    }
    const clic = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) setOuvert(false)
    }
    document.addEventListener('keydown', touche)
    document.addEventListener('pointerdown', clic)
    return () => {
      document.removeEventListener('keydown', touche)
      document.removeEventListener('pointerdown', clic)
    }
  }, [ouvert])

  const surControle = chemin?.startsWith('/controle')
  const entree = 'flex min-h-12 w-full items-center rounded-sm px-3 text-left font-bold hover:bg-fond'

  return (
    <div ref={zone} className="relative">
      <button
        ref={bouton}
        type="button"
        aria-expanded={ouvert}
        // aria-controls seulement quand le menu existe dans la page.
        aria-controls={ouvert ? 'menu-principal' : undefined}
        onClick={() => setOuvert((o) => !o)}
        className="flex min-h-11 items-center gap-2 rounded-sm bg-blanc px-3 text-sm font-bold shadow-[inset_0_0_0_1px_var(--color-trait)] hover:bg-trait-doux"
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
        Menu
      </button>
      {ouvert && (
        <nav
          id="menu-principal"
          aria-label="Menu"
          className="absolute right-0 top-full z-40 mt-2 w-60 rounded-md bg-blanc p-1.5 shadow-carte"
        >
          <ul>
            {personne?.role === 'direction' && (
              <li>
                {surControle ? (
                  <Link href="/direction" className={entree} onClick={() => setOuvert(false)}>
                    Écran de direction
                  </Link>
                ) : (
                  <Link href="/controle" className={entree} onClick={() => setOuvert(false)}>
                    Écran de contrôle
                  </Link>
                )}
              </li>
            )}
            <li>
              <button type="button" className={entree} onClick={() => void seDeconnecter()}>
                Se déconnecter
              </button>
            </li>
          </ul>
        </nav>
      )}
    </div>
  )
}
