'use client'
// Onglet « Historique » de la direction : les jours passés, un par ligne, du plus récent au plus ancien.
// Un appui sur un jour l'ouvre sur place (accordéon) : le détail par personne (tableau), les signalements
// (avec photo), le contrôle. Un seul jour ouvert à la fois ; le plus récent est ouvert au départ, comme la maquette.
//
// Données : useHistorique (historique/crochet.ts), lu une fois à l'ouverture de l'onglet, sans temps réel.
import { useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import { Bouton } from '@/composants/ui'
import Vignette from '@/composants/Vignette'
import type { JourHistorique } from '@/lib/historique'
import { dateLongue, heure } from '@/lib/jour'
import { useReseau } from '@/lib/reseau'
import { pluriel } from '@/lib/texte'
import { useHistorique } from './historique/crochet'
import { formaterNote, peutAfficherPlus, resumeJour, titreListe } from './historique/regles'

const CARTE = 'rounded-md bg-blanc shadow-[inset_0_0_0_1px_var(--color-trait)]'

function Titre() {
  return (
    <>
      {/* Le seul titre de niveau 1 de la page (la coquille de la direction n'en met pas). */}
      <h1 className="text-xl leading-tight font-extrabold">Historique</h1>
      <p className="mt-2 max-w-[600px] text-sm text-encre-2">
        Les jours passés : qui a fait quoi, à quelle heure, avec quelles notes et quels signalements.
      </p>
    </>
  )
}

/** Ligne « Pas de connexion » (l'historique ne se relit pas hors ligne). */
function HorsLigne() {
  const { enLigne } = useReseau()
  if (enLigne) return null
  return <p className="mt-3 text-sm font-bold text-rouge">Pas de connexion : l’historique ne peut pas être relu pour l’instant.</p>
}

export default function Historique() {
  const h = useHistorique()
  // Jour ouvert : undefined = « pas encore choisi » (le plus récent est ouvert), null = tous fermés.
  const [ouvert, setOuvert] = useState<string | null | undefined>(undefined)

  if (h.jours === null) {
    return (
      <div className="mt-4">
        <Titre />
        <HorsLigne />
        {h.echec && !h.enCours ? (
          <>
            <p role="alert" className="mt-4 text-encre-2">
              Impossible de charger l’historique.
            </p>
            <Bouton variante="second" className="mt-3" onClick={h.recharger}>
              Réessayer
            </Bouton>
          </>
        ) : (
          <p role="status" className="mt-4 text-encre-2">
            Chargement…
          </p>
        )}
      </div>
    )
  }

  const jours = h.jours
  const jourOuvert = ouvert === undefined ? (jours[0]?.jour ?? null) : ouvert
  const total = jours.reduce((t, j) => t + j.total, 0)
  const signalements = jours.reduce((t, j) => t + j.signalements.length, 0)
  const reprises = jours.reduce((t, j) => t + j.reprises, 0)

  return (
    <div className="mt-4">
      <Titre />
      <HorsLigne />
      {h.echec && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-encre-2">
          Impossible de relire l’historique.
          <Bouton variante="second" onClick={h.recharger} disabled={h.enCours}>
            Réessayer
          </Bouton>
        </div>
      )}

      {jours.length === 0 ? (
        <p className="mt-6 text-md text-encre-2">Aucun jour passé pour l’instant. L’historique se remplit dès demain.</p>
      ) : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
          <section aria-labelledby="titre-jours" className="min-w-0">
            <h2 id="titre-jours" className="text-lg font-extrabold">
              {titreListe(jours.length)}
            </h2>
            <ol className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2.5">
              {jours.map((j) => (
                <LigneJour
                  key={j.jour}
                  j={j}
                  fuseau={h.fuseau}
                  ouvert={j.jour === jourOuvert}
                  onBasculer={() => setOuvert(j.jour === jourOuvert ? null : j.jour)}
                />
              ))}
            </ol>
            {peutAfficherPlus(jours.length, h.demandes) && (
              <Bouton variante="second" className="mt-4" onClick={h.afficherPlus} disabled={h.enCours}>
                {h.enCours ? 'Chargement…' : 'Afficher plus de jours'}
              </Bouton>
            )}
          </section>

          {/* Résumé des jours affichés (dessous sur téléphone). */}
          <aside aria-labelledby="titre-resume" className={`${CARTE} min-w-0 self-start p-5 lg:sticky lg:top-4`}>
            <h2 id="titre-resume" className="text-md font-extrabold">
              Sur {pluriel(jours.length, 'jour', 'jours')}
            </h2>
            <dl className="mt-3 grid gap-2">
              {[
                [total, total > 1 ? 'chambres' : 'chambre'],
                [signalements, signalements > 1 ? 'signalements' : 'signalement'],
                [reprises, 'à reprendre'],
              ].map(([n, libelle]) => (
                // Le nombre est affiché avant son libellé (flex-row-reverse) mais lu après lui.
                <div key={libelle} className="flex flex-row-reverse items-baseline justify-end gap-2 rounded-sm bg-fond px-3 py-2">
                  <dt className="text-sm text-encre-2">{libelle}</dt>
                  <dd className="text-xl leading-tight font-extrabold tabular-nums">{n}</dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>
      )}
    </div>
  )
}

interface PropsLigne {
  j: JourHistorique
  fuseau: string
  ouvert: boolean
  onBasculer(): void
}

/** Un jour : le bouton (date + résumé) et, ouvert, son détail juste dessous. */
function LigneJour({ j, fuseau, ouvert, onBasculer }: PropsLigne) {
  const r = resumeJour(j, fuseau)
  const idDetail = `historique-${j.jour}`
  const date = dateLongue(j.jour)
  return (
    <li className="min-w-0">
      <button
        type="button"
        aria-expanded={ouvert}
        aria-controls={idDetail}
        onClick={onBasculer}
        className={`${CARTE} flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3.5 text-left hover:bg-fond ${
          ouvert ? 'shadow-[inset_0_0_0_2px_var(--color-encre)]' : ''
        }`}
      >
        <span className="flex items-center gap-2">
          <Icone nom={ouvert ? 'bas' : 'droite'} className="size-4 flex-none text-encre-2" />
          <strong className="text-md">{date}</strong>
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-encre-2">
          <span>
            {pluriel(j.total, 'chambre', 'chambres')}, {r.menages}
          </span>
          {r.fin && <span>{r.fin}</span>}
          {r.note && (
            <span className="inline-flex items-center gap-1">
              <Icone nom="etoile" className="size-4 fill-etoile text-etoile" />
              <span className="sr-only">Note moyenne</span>
              {r.note}
            </span>
          )}
          {r.reprises && <span>{r.reprises}</span>}
          <span>{r.signalements}</span>
          {r.nonFaites && (
            // Signalé par le texte et l'icône, pas seulement par la couleur.
            <span className="inline-flex items-center gap-1 font-bold text-rouge">
              <Icone nom="alerte" className="size-4" />
              {r.nonFaites}
            </span>
          )}
        </span>
      </button>
      <div id={idDetail} hidden={!ouvert} className={`${CARTE} mt-2 px-4 py-3.5`}>
        {ouvert && <DetailJour j={j} fuseau={fuseau} date={date} />}
      </div>
    </li>
  )
}

/** Détail d'un jour ouvert. */
function DetailJour({ j, fuseau, date }: { j: JourHistorique; fuseau: string; date: string }) {
  return (
    <>
      <h3 className="text-sm font-extrabold">Par personne</h3>
      {/* Le tableau peut défiler de côté dans son cadre sur un petit écran, jamais la page entière. */}
      <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label={`Par personne, ${date}`}>
        <table className="w-full min-w-[300px] border-collapse text-sm tabular-nums">
          <caption className="sr-only">Par personne, {date}</caption>
          <thead>
            <tr className="text-left text-encre-2">
              <th scope="col" className="pr-2 pb-1.5 font-semibold">Personne</th>
              <th scope="col" className="pr-2 pb-1.5 font-semibold">Chambres</th>
              <th scope="col" className="pr-2 pb-1.5 font-semibold">Fini à</th>
              <th scope="col" className="pb-1.5 font-semibold">Note moyenne</th>
            </tr>
          </thead>
          <tbody>
            {/* Deux personnes peuvent porter le même prénom : la clé ajoute la position. */}
            {j.personnes.map((p, i) => (
              <tr key={`${p.prenom}-${i}`} className="border-t border-trait-doux">
                <th scope="row" className="py-2 pr-2 text-left font-bold">{p.prenom}</th>
                <td className="py-2 pr-2">{p.faites === p.chambres ? p.chambres : `${p.faites} faites sur ${p.chambres}`}</td>
                <td className="py-2 pr-2">{p.fin ? heure(p.fin, fuseau) : '—'}</td>
                <td className="py-2">{p.note_moyenne === null ? '—' : `${formaterNote(p.note_moyenne)} / 3`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="mt-4 text-sm font-extrabold">Signalements</h3>
      {j.signalements.length === 0 ? (
        <p className="mt-1 text-sm text-encre-2">Aucun signalement ce jour-là.</p>
      ) : (
        <ol className="mt-2 grid gap-2.5">
          {j.signalements.map((s, i) => (
            <li key={`${s.cree_a}-${i}`} className="flex items-start gap-3">
              <Etiquette numero={s.numero} etat="controle" taille="petite" />
              <span className="min-w-0">
                <span className="sr-only">Chambre {s.numero} : </span>
                <strong className="block text-sm">{s.motifs.join(', ') || (s.photo_chemin ? 'Photo' : '')}</strong>
                {s.detail && <span className="block text-sm break-words">{s.detail}</span>}
                <small className="text-xs text-encre-2">
                  {s.prenom ?? '—'}, {heure(s.cree_a, fuseau)}
                </small>
              </span>
              {s.photo_chemin && <Vignette chemin={s.photo_chemin} numero={s.numero} className="ml-auto" />}
            </li>
          ))}
        </ol>
      )}

      <h3 className="mt-4 text-sm font-extrabold">Contrôle</h3>
      <p className="mt-1 text-sm text-encre-2">
        {pluriel(j.controlees, 'chambre contrôlée', 'chambres contrôlées')} sur {j.total}.{' '}
        {j.reprises
          ? `${pluriel(j.reprises, 'chambre renvoyée', 'chambres renvoyées')} à reprendre.`
          : 'Aucune chambre à reprendre.'}
        {j.non_faites > 0 && ` ${pluriel(j.non_faites, 'chambre non faite', 'chambres non faites')} à minuit.`}
      </p>
    </>
  )
}
