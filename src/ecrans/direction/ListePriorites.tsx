'use client'
// La liste des chambres à faire d'UNE personne, que la direction peut réordonner.
//
// Trois façons de déplacer une chambre, qui aboutissent toutes à onDeplacer(menage, rang) :
//  1. les flèches « Monter » / « Descendre » (le chemin accessible, aussi sur téléphone) ;
//  2. le clavier sur la poignée : flèche haut / bas = une place ;
//  3. le glisser-déposer de la poignée (confort), avec les Pointer Events : souris, doigt et stylet pareils.
//     Pas d'API « drag and drop » HTML5 (mal prise en charge au doigt), pas de bibliothèque.
// Les chambres « client présent » restent à la fin, sans poignée ni flèches : le serveur refuse de les déplacer.
import { useEffect, useRef, useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import Statut from '@/composants/Statut'
import { statutDe } from '@/lib/etat-menage'
import { heure } from '@/lib/jour'
import { aReprendre, type MenageEcran } from '@/lib/ordre'
import { indexDepot, rangDepot, rangFleche } from './regles'

export interface PropsListe {
  /** Chambres déplaçables, dans l'ordre affiché (rang 1 = la première). */
  mobiles: MenageEcran[]
  /** Chambres « client présent », affichées après. */
  clients: MenageEcran[]
  fuseau: string
  /** Faux hors ligne ou pendant un déplacement : poignées et flèches inactives. */
  actif: boolean
  onDeplacer(m: MenageEcran, rang: number, depuis: 'poignee' | 'monter' | 'descendre'): void
}

/** Glisser en cours : quelle chambre, d'où est parti le pointeur, où elle se poserait. */
interface Glisse {
  id: string
  pointeur: number
  /** Ordonnée de départ du pointeur (coordonnées de la page : la page peut défiler pendant le glisser). */
  y0: number
  /** Décalage actuel (px), pour faire suivre la ligne. */
  dy: number
  /** Milieu de la ligne glissée au départ, et milieux des AUTRES lignes déplaçables. */
  centre0: number
  milieux: number[]
  /** Position d'arrivée parmi les autres lignes (0 = tout en haut). */
  index: number
  /** Ordre des lignes au départ (ids). S'il change pendant le glisser (relecture en temps réel), on annule :
   *  les milieux mesurés ne correspondent plus aux lignes affichées. */
  ordre0: string
}

export default function ListePriorites({ mobiles, clients, fuseau, actif, onDeplacer }: PropsListe) {
  const [glisse, setGlisse] = useState<Glisse | null>(null)
  const lignes = useRef(new Map<string, HTMLLIElement>())

  // Échap annule un glisser en cours (la ligne revient à sa place, rien n'est envoyé).
  useEffect(() => {
    if (!glisse) return
    const auClavier = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGlisse(null)
    }
    window.addEventListener('keydown', auClavier)
    return () => window.removeEventListener('keydown', auClavier)
  }, [glisse])

  // Un passage hors ligne, ou une liste changée sous le pointeur (chambre terminée, autre ordre relu), annule le glisser.
  const ordreActuel = mobiles.map((m) => m.id).join(',')
  if (glisse && (!actif || ordreActuel !== glisse.ordre0)) setGlisse(null)

  const milieuPage = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return r.top + window.scrollY + r.height / 2
  }

  const debut = (e: React.PointerEvent<HTMLButtonElement>, m: MenageEcran) => {
    if (!actif || e.button !== 0) return
    const moi = lignes.current.get(m.id)
    if (!moi) return
    e.currentTarget.setPointerCapture(e.pointerId) // la suite du geste arrive à la poignée, même hors d'elle
    const milieux = mobiles
      .filter((x) => x.id !== m.id)
      .map((x) => lignes.current.get(x.id))
      .filter((el): el is HTMLLIElement => !!el)
      .map(milieuPage)
    const index = mobiles.findIndex((x) => x.id === m.id)
    setGlisse({ id: m.id, pointeur: e.pointerId, y0: e.pageY, dy: 0, centre0: milieuPage(moi), milieux, index, ordre0: ordreActuel })
  }

  const bouge = (e: React.PointerEvent) => {
    if (!glisse || e.pointerId !== glisse.pointeur) return
    const dy = e.pageY - glisse.y0
    setGlisse({ ...glisse, dy, index: indexDepot(glisse.milieux, glisse.centre0 + dy) })
  }

  const fin = (e: React.PointerEvent, m: MenageEcran) => {
    if (!glisse || e.pointerId !== glisse.pointeur) return
    setGlisse(null)
    const rang = rangDepot(mobiles, m.id, glisse.index)
    if (rang !== null) onDeplacer(m, rang, 'poignee')
  }

  const auClavier = (e: React.KeyboardEvent, m: MenageEcran) => {
    const sens = e.key === 'ArrowUp' ? 'monter' : e.key === 'ArrowDown' ? 'descendre' : null
    if (!sens) return
    e.preventDefault() // pas de défilement de la page
    const rang = rangFleche(mobiles, m.id, sens)
    if (actif && rang !== null) onDeplacer(m, rang, 'poignee')
  }

  const fleche = (m: MenageEcran, sens: 'monter' | 'descendre') => {
    const rang = rangFleche(mobiles, m.id, sens)
    // aria-disabled plutôt que disabled : un bouton désactivé perd le focus, et l'utilisateur du clavier
    // se retrouverait en haut de la page après avoir monté une chambre en n° 1.
    const inactif = !actif || rang === null
    return (
      <button
        type="button"
        id={`${sens}-${m.id}`}
        aria-disabled={inactif}
        aria-label={`${sens === 'monter' ? 'Monter' : 'Descendre'} la chambre ${m.numero}`}
        onClick={() => !inactif && rang !== null && onDeplacer(m, rang, sens)}
        className={`grid size-11 place-items-center rounded-sm shadow-[inset_0_0_0_1px_var(--color-trait)] ${
          inactif ? 'cursor-default text-eteint' : 'text-encre hover:bg-fond'
        }`}
      >
        <Icone nom={sens === 'monter' ? 'haut' : 'bas'} />
      </button>
    )
  }

  // Ligne commune (déplaçable ou client présent). `rang` : numéro affiché.
  const ligne = (m: MenageEcran, rang: number, mobile: boolean) => {
    const enMain = glisse?.id === m.id
    // Repère d'insertion : au-dessus de la ligne qui suivra la chambre posée, ou sous la dernière.
    const autres = glisse ? mobiles.filter((x) => x.id !== glisse.id) : []
    // Pas de repère si la chambre serait reposée à sa place.
    const utile = glisse !== null && rangDepot(mobiles, glisse.id, glisse.index) !== null
    const marqueAvant = mobile && utile && glisse !== null && !enMain && autres[glisse.index]?.id === m.id
    const marqueApres = mobile && utile && glisse !== null && !enMain && glisse.index === autres.length && autres.at(-1)?.id === m.id
    const statut = <Statut {...statutDe(m, fuseau)} />
    return (
      <li
        key={m.id}
        ref={(el) => {
          if (el) lignes.current.set(m.id, el)
          else lignes.current.delete(m.id)
        }}
        style={enMain ? { transform: `translateY(${glisse.dy}px)` } : undefined}
        className={`relative grid grid-cols-[44px_74px_minmax(0,1fr)_92px] items-center gap-2 rounded-md bg-blanc py-1.5 pr-1.5 md:grid-cols-[44px_30px_74px_minmax(0,1fr)_200px_92px] md:gap-3 ${
          enMain ? 'z-10 shadow-[inset_0_0_0_2px_var(--color-encre),var(--shadow-carte)]' : 'shadow-[inset_0_0_0_1px_var(--color-trait)]'
        }`}
      >
        {marqueAvant && <span aria-hidden="true" className="absolute inset-x-2 -top-[6px] h-[3px] rounded-full bg-encre" />}
        {marqueApres && <span aria-hidden="true" className="absolute inset-x-2 -bottom-[6px] h-[3px] rounded-full bg-encre" />}
        {mobile ? (
          <button
            type="button"
            id={`poignee-${m.id}`}
            aria-disabled={!actif}
            aria-label={`Faire glisser la chambre ${m.numero} (ou flèches du clavier)`}
            onPointerDown={(e) => debut(e, m)}
            onPointerMove={bouge}
            onPointerUp={(e) => fin(e, m)}
            onPointerCancel={() => setGlisse(null)}
            onKeyDown={(e) => auClavier(e, m)}
            // touch-action: none sur la poignée seulement : ailleurs, le doigt fait défiler la page.
            className={`grid h-11 w-11 touch-none place-items-center rounded-sm ${
              actif ? (enMain ? 'cursor-grabbing text-encre' : 'cursor-grab text-encre-3 hover:text-encre') : 'cursor-default text-eteint'
            }`}
          >
            <Icone nom="poignee" epaisseur={3.2} />
          </button>
        ) : (
          <span aria-hidden="true" />
        )}
        <span className="hidden text-right text-sm font-bold text-encre-2 md:block">{rang}</span>
        <Etiquette numero={m.numero} etat="afaire" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <strong className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-md leading-tight font-bold">
            Chambre {m.numero}
            {m.type === 'depart' ? (
              <span className="rounded-[6px] bg-encre px-2 py-0.5 text-xs font-extrabold tracking-[.03em] text-white uppercase">Départ</span>
            ) : (
              <span className="rounded-[6px] px-2 py-0.5 text-xs font-extrabold tracking-[.03em] text-encre-2 uppercase shadow-[inset_0_0_0_1.5px_var(--color-encre-3)]">
                Recouche
              </span>
            )}
          </strong>
          {m.type_chambre && <span className="truncate text-sm text-encre-2">{m.type_chambre}</span>}
          <span className="md:hidden">{statut}</span>
          {aReprendre(m) && (
            <span className="text-sm font-semibold text-rouge">
              Contrôle {m.reprise_a ? `de ${heure(m.reprise_a, fuseau)} ` : ''}: {m.reprise_motif}
            </span>
          )}
        </span>
        <span className="hidden md:block">{statut}</span>
        {mobile ? (
          <span className="flex gap-1">
            {fleche(m, 'monter')}
            {fleche(m, 'descendre')}
          </span>
        ) : (
          <span aria-hidden="true" />
        )}
      </li>
    )
  }

  return (
    <>
      {/* select-none pendant le glisser : la souris ne sélectionne pas le texte des lignes survolées. */}
      <ol className={`mt-2 grid gap-2 ${glisse ? 'select-none' : ''}`}>
        {mobiles.map((m, i) => ligne(m, i + 1, true))}
        {clients.map((m, i) => ligne(m, mobiles.length + i + 1, false))}
      </ol>
      {clients.length > 0 && (
        <p className="mt-1.5 text-sm text-encre-2">Client présent : la chambre reste en fin de liste.</p>
      )}
    </>
  )
}
