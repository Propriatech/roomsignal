'use client'
// Cloche de l'en-tête (tous les écrans) : pastille des non lues, et panneau des notifications sous la cloche.
//
// À l'ouverture, les non lues restent en gras quelques instants, puis sont marquées lues côté serveur
// (la pastille disparaît). Elles gardent leur marque « Nouvelle » tant que le panneau reste ouvert, pour que
// la personne voie ce qui est arrivé ; à la réouverture, elles apparaissent lues.
// Le panneau est une fenêtre non modale (comme le menu) : Échap, le bouton « Fermer » ou un appui ailleurs
// la ferment, et le focus revient à la cloche.
import { useEffect, useRef, useState } from 'react'
import { libelleHeure, nomAccessible, texteBadge } from '@/lib/cloche'
import { useNotifications } from '@/lib/notifications'
import { activerPush, lireEtatPush, synchroniserPush } from '@/lib/push'
import type { EtatPush } from '@/lib/push-etat'
import Icone from './Icone'

/** Délai avant de marquer lues les notifications vues à l'ouverture. */
const DELAI_LECTURE = 1500

export default function Cloche() {
  const { liste, nonLues, fuseau, chargement, marquerLues } = useNotifications()
  const [ouvert, setOuvert] = useState(false)
  // Position du panneau (sous la cloche, collé au bord droit de l'écran), mesurée à l'ouverture.
  const [haut, setHaut] = useState(64)
  // Id des notifications non lues pendant que le panneau est ouvert : elles gardent leur marque « Nouvelle ».
  const [vuesNouvelles, setVuesNouvelles] = useState<ReadonlySet<string>>(new Set())
  const zone = useRef<HTMLDivElement>(null)
  const bouton = useRef<HTMLButtonElement>(null)
  const panneau = useRef<HTMLElement>(null)
  // Alertes sur le téléphone verrouillé : où en est cet appareil (voir push-etat.ts).
  const [push, setPush] = useState<EtatPush>('indisponible')
  const [activation, setActivation] = useState(false)

  // La cloche n'existe que session ouverte : c'est le moment de (re)ranger cet appareil pour la personne
  // connectée, s'il a déjà autorisé les alertes, puis de lire son état pour l'afficher.
  useEffect(() => {
    let actif = true
    void synchroniserPush()
      .then(lireEtatPush)
      .then((e) => {
        if (actif) setPush(e)
      })
    return () => {
      actif = false
    }
  }, [])

  const activer = async () => {
    setActivation(true)
    const e = await activerPush()
    setPush(e)
    setActivation(false)
  }

  const fermer = (rendreFocus: boolean) => {
    setOuvert(false)
    if (rendreFocus) bouton.current?.focus()
  }

  const basculer = () => {
    if (ouvert) return fermer(false)
    const r = bouton.current?.getBoundingClientRect()
    if (r) setHaut(Math.round(r.bottom + 8))
    setVuesNouvelles(new Set())
    setOuvert(true)
  }

  // À l'ouverture, le focus va dans le panneau (sur son titre) : un lecteur d'écran annonce « Notifications ».
  useEffect(() => {
    if (ouvert) panneau.current?.focus()
  }, [ouvert])

  // Panneau ouvert et des non lues (à l'ouverture, ou arrivées pendant) : on les retient, puis on marque lu.
  // Seul ce qui est affiché est marqué : jusqu'à l'heure de la plus récente affichée (liste triée, la plus récente d'abord).
  const idsNonLues = liste.filter((x) => !x.lue).map((x) => x.id).join(',')
  const plusRecente = liste[0]?.cree_a ?? null
  useEffect(() => {
    if (!ouvert || !idsNonLues) return
    setVuesNouvelles((avant) => new Set([...avant, ...idsNonLues.split(',')]))
    const minuterie = setTimeout(() => void marquerLues(plusRecente), DELAI_LECTURE)
    return () => clearTimeout(minuterie)
  }, [ouvert, idsNonLues, plusRecente, marquerLues])

  // Fermer avec Échap (le focus revient à la cloche) ou par un appui ailleurs.
  useEffect(() => {
    if (!ouvert) return
    const touche = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fermer(true)
    }
    const appui = (e: PointerEvent) => {
      if (!zone.current?.contains(e.target as Node)) fermer(false)
    }
    document.addEventListener('keydown', touche)
    document.addEventListener('pointerdown', appui)
    return () => {
      document.removeEventListener('keydown', touche)
      document.removeEventListener('pointerdown', appui)
    }
  }, [ouvert])

  const badge = chargement ? null : texteBadge(nonLues)
  const heures = new Map(liste.map((x) => [x.id, libelleHeure(x.cree_a, fuseau)]))
  const queDuJour = [...heures.values()].every((h) => /^\d+ h/.test(h))
  const colonneHeure = queDuJour ? 'grid-cols-[4.25rem_1fr]' : 'grid-cols-[7.5rem_1fr]'

  return (
    <div ref={zone}>
      <button
        ref={bouton}
        type="button"
        aria-label={nomAccessible(nonLues, chargement)}
        aria-expanded={ouvert}
        aria-controls={ouvert ? 'panneau-notifications' : undefined}
        onClick={basculer}
        className="relative grid size-11 place-items-center rounded-full bg-blanc text-encre shadow-[inset_0_0_0_1px_var(--color-trait)] hover:bg-trait-doux"
      >
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {badge && (
          <b aria-hidden="true" className="absolute -top-[3px] -right-[3px] h-5 min-w-5 rounded-[10px] bg-rouge px-[5px] text-center text-xs leading-5 font-bold text-white">
            {badge}
          </b>
        )}
      </button>

      {ouvert && (
        <section
          ref={panneau}
          id="panneau-notifications"
          role="dialog"
          aria-labelledby="titre-notifications"
          tabIndex={-1}
          style={{ top: haut, maxHeight: `calc(100dvh - ${haut + 16}px)` }}
          className="fixed right-3 z-40 w-[min(380px,calc(100vw-24px))] overflow-y-auto rounded-md bg-blanc p-4 shadow-carte outline-none ring-1 ring-trait"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 id="titre-notifications" className="text-md font-extrabold">
              Notifications
            </h2>
            <button
              type="button"
              onClick={() => fermer(true)}
              aria-label="Fermer les notifications"
              className="-my-2 -mr-2 grid size-11 place-items-center rounded-sm hover:bg-fond"
            >
              <Icone nom="x" className="size-5" epaisseur={2.4} />
            </button>
          </div>
          {push !== 'indisponible' && (
            <div className="mb-3 rounded-sm bg-fond p-3 text-sm">
              {push === 'a-activer' && (
                <>
                  <p>Recevez les alertes sur cet appareil, même verrouillé.</p>
                  <button
                    type="button"
                    disabled={activation}
                    onClick={() => void activer()}
                    className="mt-2 min-h-11 w-full rounded-sm bg-encre px-3 font-bold text-white hover:bg-encre-survol disabled:bg-encre-3"
                  >
                    {activation ? 'Activation…' : 'Activer les alertes'}
                  </button>
                </>
              )}
              {push === 'active' && (
                <p role="status">
                  <strong>Alertes activées</strong> sur cet appareil, même verrouillé.
                </p>
              )}
              {push === 'a-installer' && (
                <p>
                  Pour recevoir les alertes téléphone verrouillé : dans Safari, touchez <strong>Partager</strong>, puis{' '}
                  <strong>« Sur l’écran d’accueil »</strong>, et ouvrez RoomSignal par cette icône (iPhone à jour : iOS 16.4 ou plus récent).
                </p>
              )}
              {push === 'refuse' && (
                <p>Les alertes sont bloquées sur cet appareil. Autorisez-les dans les réglages du téléphone.</p>
              )}
            </div>
          )}
          {liste.length === 0 ? (
            <p className="text-sm text-encre-2">Aucune notification pour l’instant.</p>
          ) : (
            <ol className="grid gap-2.5">
              {liste.map((x) => {
                const nouvelle = !x.lue || vuesNouvelles.has(x.id)
                return (
                  // Colonne de l'heure de largeur fixe : les textes restent alignés (plus large s'il y a « hier »).
                  <li key={x.id} className={`grid ${colonneHeure} gap-x-2 text-sm`}>
                    <time dateTime={x.cree_a} className="whitespace-nowrap text-encre-2 tabular-nums">
                      {heures.get(x.id)}
                    </time>
                    <span className={nouvelle ? 'font-bold' : undefined}>
                      {nouvelle && (
                        <>
                          <span aria-hidden="true" className="mr-1.5 inline-block size-2 rounded-full bg-bleu align-middle" />
                          <span className="sr-only">Nouvelle : </span>
                        </>
                      )}
                      {x.texte}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}
    </div>
  )
}
