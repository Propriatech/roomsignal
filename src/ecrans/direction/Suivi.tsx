'use client'
// Onglet « Suivi » de la direction : avancement de la journée, chambres à faire de chaque personne (que la direction
// peut réordonner), chambres faites, et à côté (dessous sur téléphone) l'avancement par personne, les signalements
// du jour et les dernières mises à jour (journal d'activité).
//
// Réordonner : `deplacerPriorite(menageId, rang)` passe par useExecuter (src/lib/actions-ecran.ts), comme les autres
// écrans : le nouvel ordre s'affiche tout de suite, revient en arrière avec un message si l'appel échoue, et une
// seule action part à la fois (un double clic sur une flèche n'envoie qu'un déplacement).
// L'ordre « optimiste » est gardé par personne : une ligne { id: personne, ordre: [ids des chambres] }.
import { useEffect, useRef, useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import Jauge from '@/composants/Jauge'
import Statut from '@/composants/Statut'
import Vignette from '@/composants/Vignette'
import { usePrenoms } from '@/ecrans/controle/crochets'
import { deplacerPriorite } from '@/lib/actions'
import { useExecuter } from '@/lib/actions-ecran'
import { dateLongue, FUSEAU_PAR_DEFAUT, heure } from '@/lib/jour'
import type { MenageEcran } from '@/lib/ordre'
import { useReseau } from '@/lib/reseau'
import { useJourCourant, useJournee } from '@/lib/temps-reel'
import ListePriorites from './ListePriorites'
import {
  appliquerOrdre,
  avancementGlobal,
  avancementParPersonne,
  comparerHeures,
  decisionFocus,
  deplacerDansListe,
  finirMarque,
  grouperAFaire,
  type MarqueFocus,
} from './regles'

/** Ordre en attente des chambres déplaçables d'une personne (id = id de la personne). */
interface OrdrePersonne {
  id: string
  ordre: string[]
}

const etiquetteEtat = (m: MenageEcran | undefined) => m?.statut ?? 'libre'

export default function Suivi() {
  const jour = useJourCourant()
  const { menages, signalements, reglages, chambres, activite, chargement, recharger } = useJournee(jour, { activite: true })
  const { enLigne } = useReseau()
  const prenoms = usePrenoms([...new Set([...menages.map((m) => m.personne_id), ...signalements.map((s) => s.personne_id)])])
  const prenomDe = (id: string) => prenoms.get(id) ?? '…'
  const { executer, occupe, appliquer } = useExecuter<OrdrePersonne>({ recharger })
  const [annonce, setAnnonce] = useState('')
  const fuseau = reglages?.fuseau ?? FUSEAU_PAR_DEFAUT

  // Chambres à faire par personne, avec l'ordre en attente posé par-dessus l'ordre lu.
  const groupesLus = grouperAFaire(menages, prenomDe)
  const ordres = appliquer(groupesLus.map((g) => ({ id: g.personneId, ordre: g.mobiles.map((m) => m.id) })))
  const groupes = groupesLus.map((g, i) => ({ ...g, mobiles: appliquerOrdre(g.mobiles, ordres[i].ordre) }))

  // ── Focus après un déplacement (règle dans regles.ts : decisionFocus) ──
  // La marque est posée seulement quand le déplacement est vraiment lancé (dans l'appel, que l'exécuteur
  // n'appelle pas pour un appui ignoré), et seul ce déplacement peut la finir (jeton).
  const marque = useRef<MarqueFocus | null>(null)
  const jetons = useRef(0)
  const [finDeplacement, setFinDeplacement] = useState(0) // change à la fin d'un déplacement : dernière décision
  // Ordre affiché, en un texte : l'effet ne tourne que quand des lignes ont changé de place (ou à la fin).
  const ordreAffiche = groupes.map((g) => g.mobiles.map((m) => m.id).join(',')).join('|')
  useEffect(() => {
    const actif = document.activeElement
    const idActif = !actif || actif === document.body ? null : actif.id
    const d = decisionFocus(marque.current, idActif)
    if (d === 'rendre' || d === 'rendre-et-effacer') document.getElementById(marque.current!.id)?.focus()
    if (d === 'effacer' || d === 'rendre-et-effacer') marque.current = null
  }, [ordreAffiche, finDeplacement])
  // Un clic ou une touche ailleurs que sur la commande marquée, ou Échap : l'utilisateur passe à autre chose, on oublie la marque
  // (un clic dans le vide pendant l'envoi ne doit pas ramener le focus sur la ligne).
  useEffect(() => {
    const ailleurs = (e: Event) => {
      const cible = e.target as HTMLElement | null
      const echap = e instanceof KeyboardEvent && e.key === 'Escape' // Échap : « laisse-moi tranquille »
      if (marque.current && (echap || cible?.id !== marque.current.id)) marque.current = null
    }
    document.addEventListener('pointerdown', ailleurs, true)
    document.addEventListener('keydown', ailleurs, true)
    return () => {
      document.removeEventListener('pointerdown', ailleurs, true)
      document.removeEventListener('keydown', ailleurs, true)
    }
  }, [])

  async function deplacer(personneId: string, mobiles: MenageEcran[], m: MenageEcran, rang: number, depuis: string) {
    const commande = depuis === 'poignee' ? `poignee-${m.id}` : `${depuis}-${m.id}`
    const ordre = deplacerDansListe(
      mobiles.map((x) => x.id),
      m.id,
      rang,
    )
    let jeton = 0 // reste 0 si l'exécuteur ignore l'appui (une action est déjà en cours)
    const ok = await executer(personneId, { ordre }, () => {
      jeton = ++jetons.current
      marque.current = { id: commande, jeton, enCours: true }
      return deplacerPriorite(m.id, rang)
    })
    if (jeton !== 0 && marque.current?.jeton === jeton) {
      marque.current = finirMarque(marque.current, jeton)
      setFinDeplacement((n) => n + 1)
    }
    // Annonce pour les lecteurs d'écran (le toast dit déjà un échec). Vidée d'abord, pour que deux messages
    // identiques de suite soient tous deux lus.
    if (ok) {
      const texte = `Chambre ${m.numero} passe en n° ${rang} pour ${prenomDe(personneId)}`
      setAnnonce('')
      setTimeout(() => setAnnonce(texte), 100)
    }
  }

  if (!jour || chargement) {
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }

  const total = avancementGlobal(menages)
  const parPersonne = avancementParPersonne(menages, prenomDe)
  const terminees = menages
    .filter((m) => m.statut === 'termine')
    .sort((a, b) => comparerHeures(a.termine_a, b.termine_a))
  const controlees = menages
    .filter((m) => m.statut === 'controle')
    .sort((a, b) => comparerHeures(a.controle_a, b.controle_a, 'decroissant'))
  const nbAFaire = groupes.reduce((n, g) => n + g.mobiles.length + g.clients.length, 0)
  const numeroDe = new Map(chambres.map((c) => [c.id, c.numero]))
  const menageDe = new Map(menages.map((m) => [m.chambre_id, m]))
  const signalesRecents = [...signalements].reverse() // le plus récent d'abord, comme la maquette
  const actif = enLigne && !occupe

  const compte = (n: number) => <span className="ml-1.5 text-md font-bold text-encre-2">{n}</span>

  // Ligne compacte d'une chambre faite (terminée ou contrôlée).
  const ligneFaite = (m: MenageEcran) => (
    <li key={m.id} className="flex min-h-14 items-center gap-3 rounded-md px-2 py-1.5">
      <Etiquette numero={m.numero} etat={m.statut} />
      <span className="flex min-w-0 flex-1 flex-col">
        <strong className="text-md">Chambre {m.numero}</strong>
        <span className="text-sm text-encre-2">{prenomDe(m.personne_id)}</span>
      </span>
      {m.statut === 'termine' ? (
        <Statut etat="termine" heure={m.termine_a ? heure(m.termine_a, fuseau) : ''} />
      ) : (
        <span className="flex flex-col items-end gap-0.5">
          <Statut etat="controle" note={m.note} />
          {m.controle_a && <span className="text-sm text-encre-2">à {heure(m.controle_a, fuseau)}</span>}
        </span>
      )}
    </li>
  )

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-xl leading-tight font-extrabold">Suivi du ménage</h1>
        <p className="text-sm text-encre-2">{dateLongue(jour)}</p>
      </div>
      <p className="mt-2 max-w-[600px] text-sm text-encre-2">
        Faites glisser une chambre ou utilisez les flèches pour la faire passer avant les autres. La personne concernée et la
        contrôleuse voient le nouvel ordre tout de suite.
      </p>
      <div className="mt-3 max-w-[600px]">
        <p className="text-md text-encre-2">
          <strong className="text-encre">
            {total.faites} sur {total.total}
          </strong>{' '}
          chambres faites
        </p>
        <Jauge className="mt-2" controlees={total.controlees} terminees={total.terminees} total={total.total} />
      </div>

      {/* Annonce des déplacements réussis (« Chambre 104 passe en n° 2 pour Ana »). */}
      <p aria-live="polite" className="sr-only">
        {annonce}
      </p>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          <section aria-labelledby="titre-afaire">
            <h3 id="titre-afaire" className="text-lg font-extrabold">
              À faire {compte(nbAFaire)}
            </h3>
            {groupes.length === 0 ? (
              <p className="mt-2 text-md text-encre-2">Aucune chambre.</p>
            ) : (
              groupes.map((g) => (
                <section key={g.personneId} aria-labelledby={`personne-${g.personneId}`} className="mt-4">
                  <h4 id={`personne-${g.personneId}`} className="text-md font-extrabold">
                    {prenomDe(g.personneId)}{' '}
                    <span className="text-sm font-bold text-encre-2">{g.mobiles.length + g.clients.length} à faire</span>
                  </h4>
                  <ListePriorites
                    mobiles={g.mobiles}
                    clients={g.clients}
                    fuseau={fuseau}
                    actif={actif}
                    onDeplacer={(m, rang, depuis) => void deplacer(g.personneId, g.mobiles, m, rang, depuis)}
                  />
                </section>
              ))
            )}
          </section>

          <section aria-labelledby="titre-terminees" className="mt-8">
            <h3 id="titre-terminees" className="text-lg font-extrabold">
              Terminées, à contrôler {compte(terminees.length)}
            </h3>
            {terminees.length ? <ol className="mt-2 grid gap-1">{terminees.map(ligneFaite)}</ol> : <p className="mt-2 text-md text-encre-2">Aucune chambre.</p>}
          </section>

          <section aria-labelledby="titre-controlees" className="mt-8">
            <h3 id="titre-controlees" className="text-lg font-extrabold">
              Contrôlées {compte(controlees.length)}
            </h3>
            {controlees.length ? <ol className="mt-2 grid gap-1">{controlees.map(ligneFaite)}</ol> : <p className="mt-2 text-md text-encre-2">Aucune chambre.</p>}
          </section>
        </div>

        {/* Colonne de côté (dessous sur téléphone). */}
        <aside aria-label="Avancement, signalements et dernières mises à jour" className="min-w-0 rounded-lg bg-blanc p-5 shadow-[inset_0_0_0_1px_var(--color-trait)] lg:sticky lg:top-4 lg:self-start">
          <section aria-labelledby="titre-avancement">
            <h3 id="titre-avancement" className="text-md font-extrabold">
              Avancement
            </h3>
            {parPersonne.length === 0 ? (
              <p className="mt-2 text-sm text-encre-2">Aucune chambre prévue aujourd’hui.</p>
            ) : (
              <ul className="mt-3 grid gap-3.5">
                {parPersonne.map((p) => (
                  <li key={p.personneId}>
                    <div className="flex justify-between gap-3 text-sm">
                      <strong className="inline-flex items-center gap-1.5">
                        {prenomDe(p.personneId)}
                        {p.aTermine && (
                          <span className="inline-flex items-center gap-1 font-semibold text-vert">
                            <Icone nom="check" className="size-4" />a terminé
                          </span>
                        )}
                      </strong>
                      <span className="text-encre-2">
                        {p.faites} sur {p.total} faites
                      </span>
                    </div>
                    <Jauge className="mt-1.5 h-2!" controlees={p.controlees} terminees={p.terminees} total={p.total} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="titre-signalements" className="mt-7">
            <h3 id="titre-signalements" className="text-md font-extrabold">
              Signalements du jour <span className="text-sm font-bold text-encre-2">{signalements.length}</span>
            </h3>
            {signalesRecents.length === 0 ? (
              <p className="mt-2 text-sm text-encre-2">Aucun signalement.</p>
            ) : (
              <ol className="mt-3 grid gap-2.5">
                {signalesRecents.map((s) => {
                  const numero = numeroDe.get(s.chambre_id) ?? '?'
                  return (
                    <li key={s.id} className="flex items-start gap-3">
                      <Etiquette numero={numero} etat={etiquetteEtat(menageDe.get(s.chambre_id))} taille="petite" />
                      <span className="min-w-0">
                        <span className="sr-only">Chambre {numero} : </span>
                        <strong className="block text-sm">{s.motifs.join(', ') || (s.photo_chemin ? 'Photo' : '')}</strong>
                        {s.detail && <span className="block text-sm break-words">{s.detail}</span>}
                        <small className="text-xs text-encre-2">
                          {prenomDe(s.personne_id)}, {heure(s.cree_a, fuseau)}
                        </small>
                      </span>
                      {s.photo_chemin && <Vignette chemin={s.photo_chemin} numero={numero} className="ml-auto" />}
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="titre-activite" className="mt-7">
            <h3 id="titre-activite" className="text-md font-extrabold">
              Dernières mises à jour
            </h3>
            {activite.length === 0 ? (
              <p className="mt-2 text-sm text-encre-2">Rien pour le moment.</p>
            ) : (
              <ol className="mt-3 grid gap-2.5">
                {activite.map((a) => (
                  <li key={a.id} className="grid grid-cols-[64px_minmax(0,1fr)] gap-2 text-sm">
                    <time dateTime={a.cree_a} className="whitespace-nowrap text-encre-2">
                      {heure(a.cree_a, fuseau)}
                    </time>
                    <span className="break-words">{a.texte}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
