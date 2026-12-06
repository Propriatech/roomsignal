'use client'
// Cadre commun des écrans connectés : bandeau réseau, en-tête (nom de l'application, prénom, cloche, menu), contenu.
import { NOM_APPLICATION } from '@/lib/app'
import { useSession } from '@/lib/session'
import BandeauReseau from './BandeauReseau'
import Cloche from './Cloche'
import Menu from './Menu'

export interface PropsCoquille {
  titre: string
  children: React.ReactNode
  /** 'etroite' : colonne centrée de 720 px au plus (écran employé, pensé pour le téléphone).
   *  'large' : 1400 px au plus (tableau + panneau de côté sur ordinateur). */
  largeur?: 'normale' | 'etroite' | 'large'
  /** Vrai (par défaut) : `titre` est le <h1> de la page. Faux : simple texte discret, quand le contenu porte
   *  lui-même le <h1> (onglets de la direction), pour n'avoir ni deux grands titres empilés ni deux <h1>. */
  titreEnTitre?: boolean
}

const LARGEURS = { etroite: 'max-w-[720px]', normale: 'max-w-5xl', large: 'max-w-[1400px]' } as const

export default function Coquille({ titre, children, largeur = 'normale', titreEnTitre = true }: PropsCoquille) {
  const { personne } = useSession()
  return (
    <div className="flex min-h-dvh flex-col">
      <BandeauReseau />
      <header className="flex items-center justify-between gap-3 border-b border-trait bg-blanc px-5 py-3">
        {/* min-w-0 + truncate : un prénom long se coupe (…) au lieu de pousser la cloche et le menu hors de l'écran. */}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-xs font-bold tracking-wide text-encre-2 uppercase">{NOM_APPLICATION}</p>
          <p className="truncate text-md font-extrabold">{personne?.prenom}</p>
        </div>
        <div className="flex flex-none items-center gap-2">
          <Cloche />
          <Menu />
        </div>
      </header>
      <main className={`mx-auto w-full ${LARGEURS[largeur]} flex-1 px-5 pt-6 pb-10 md:px-8`}>
        {titreEnTitre ? (
          <h1 className="text-xl leading-tight font-extrabold tracking-[-0.01em]">{titre}</h1>
        ) : (
          <p className="text-sm font-bold tracking-wide text-encre-2 uppercase">{titre}</p>
        )}
        {children}
      </main>
    </div>
  )
}
