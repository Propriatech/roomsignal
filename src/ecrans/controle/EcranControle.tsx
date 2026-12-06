'use client'
// Écran de la contrôleuse (et de la direction) : toutes les chambres du jour en clés colorées, rangées par étage,
// la liste « À contrôler en premier », et la fiche d'une chambre pour noter (1 à 3 étoiles) ou renvoyer.
// Téléphone : tout en une colonne, la fiche monte du bas. Ordinateur : tableau à gauche, liste ou fiche à droite.
//
// Les actions (« Valider le contrôle », « Renvoyer ») passent par useExecuter (src/lib/actions-ecran.ts), comme
// l'écran employé : changement optimiste, appel, relecture, retour arrière + message en cas d'échec, une action à la fois.
import { useEffect, useRef, useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import { useToast } from '@/composants/Toast'
import { controler, renvoyer } from '@/lib/actions'
import { useExecuter } from '@/lib/actions-ecran'
import { dateLongue, FUSEAU_PAR_DEFAUT, heure, horodatage } from '@/lib/jour'
import type { MenageEcran } from '@/lib/ordre'
import { useReseau } from '@/lib/reseau'
import { useJourCourant, useJournee } from '@/lib/temps-reel'
import CleChambre from './CleChambre'
import { useEcranLarge, usePrenoms } from './crochets'
import FicheControle from './FicheControle'
import { grouperParEtage } from '@/lib/etages'
import { aControlerEnPremier, compterCases, texteAControler, type Compteurs } from './regles'

/** Une case du tableau : une chambre, avec sa ligne du jour si elle en a une. */
interface Case {
  chambreId: string
  numero: string
  etage: number | null
  typeChambre: string | null
  menage: MenageEcran | null
}

type Filtre = keyof Compteurs | null

export default function EcranControle() {
  const jour = useJourCourant()
  const { menages: lus, signalements, reglages, chambres, chargement, recharger } = useJournee(jour)
  const { enLigne } = useReseau()
  const afficher = useToast()
  const large = useEcranLarge()
  // Personnes des chambres ET auteurs des signalements (« Signalé par … »).
  const prenoms = usePrenoms([...new Set([...lus.map((m) => m.personne_id), ...signalements.map((s) => s.personne_id)])])
  const prenomDe = (id: string) => prenoms.get(id) ?? '…'

  const { executer, occupe, appliquer } = useExecuter<MenageEcran>({ recharger })
  const [ficheId, setFicheId] = useState<string | null>(null) // id de la CHAMBRE dont la fiche est ouverte
  const [filtre, setFiltre] = useState<Filtre>(null)

  const fuseau = reglages?.fuseau ?? FUSEAU_PAR_DEFAUT

  // Lignes du jour avec les changements en attente.
  const menages = appliquer(lus)
  const parChambre = new Map(menages.map((m) => [m.chambre_id, m]))
  // Les chambres actives, plus toute chambre retirée qui aurait quand même une ligne aujourd'hui.
  const cases: Case[] = chambres
    .filter((c) => c.active || parChambre.has(c.id))
    .map((c) => ({ chambreId: c.id, numero: c.numero, etage: c.etage, typeChambre: c.type_chambre, menage: parChambre.get(c.id) ?? null }))
  const groupes = grouperParEtage(cases)
  const nombres = compterCases(cases.map((c) => c.menage))
  const enPremier = aControlerEnPremier(menages)
  const signalementsDe = (chambreId: string) => signalements.filter((s) => s.chambre_id === chambreId)
  const fiche = cases.find((c) => c.chambreId === ficheId) ?? null

  // Pour lire l'heure de contrôle enregistrée par la base après la relecture.
  const dernieres = useRef(menages)
  useEffect(() => {
    dernieres.current = menages
  })

  async function valider(m: MenageEcran, note: number, commentaire: string) {
    const modification = m.statut === 'controle'
    const ok = await executer(
      m.id,
      // controle_a : la base garde l'heure de la première validation.
      { statut: 'controle', note, commentaire: commentaire || null, controle_a: m.controle_a ?? horodatage() },
      () => controler(m.id, note, commentaire || null),
    )
    if (!ok) return false
    const relue = dernieres.current.find((x) => x.id === m.id)?.controle_a
    afficher(
      modification
        ? `Contrôle de la chambre ${m.numero} modifié.`
        : `Chambre ${m.numero} contrôlée${relue ? ` à ${heure(relue, fuseau)}` : ''}.`,
    )
    return true
  }

  async function renvoyerChambre(m: MenageEcran, motif: string) {
    const ok = await executer(
      m.id,
      {
        statut: 'afaire',
        reprise_motif: motif,
        reprise_a: horodatage(),
        termine_a: null,
        controle_a: null,
        note: null,
        commentaire: null,
        client_present_a: null,
      },
      () => renvoyer(m.id, motif),
    )
    if (!ok) return false
    fermer()
    afficher(`Chambre ${m.numero} renvoyée à ${prenomDe(m.personne_id)}. La chambre est en haut de sa liste.`)
    return true
  }

  // Fermer la fiche rend le focus à la clé de la chambre (sur ordinateur ; la feuille le fait seule sur téléphone).
  const fermer = () => {
    const id = ficheId
    setFicheId(null)
    if (large && id) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-chambre="${id}"]`)?.focus())
  }

  if (!jour || chargement) {
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }

  const actif = enLigne && !occupe

  const compteurFiltre = (cle: keyof Compteurs, libelle: string, couleur: string) => (
    <button
      type="button"
      aria-pressed={filtre === cle}
      onClick={() => setFiltre((f) => (f === cle ? null : cle))}
      className={`flex min-h-11 flex-col gap-1 rounded-md bg-blanc p-2.5 text-left ${
        filtre === cle ? 'shadow-[inset_0_0_0_3px_var(--color-encre)]' : 'shadow-[inset_0_0_0_1px_var(--color-trait)]'
      }`}
    >
      <b className={`text-xl leading-none font-extrabold ${couleur}`}>{nombres[cle]}</b>
      <span className={`text-sm font-semibold whitespace-nowrap ${couleur || 'text-encre-2'}`}>{libelle}</span>
    </button>
  )

  // L'état d'une clé appartient-il au filtre choisi ? (« À faire » : reprises et clients présents compris.)
  const dansFiltre = (m: MenageEcran | null) => !filtre || (m !== null && m.statut === filtre)

  const tableau = (
    <>
      <div role="group" aria-label="Filtrer le tableau des chambres" className="mt-4 grid max-w-[600px] grid-cols-3 gap-2">
        {compteurFiltre('afaire', 'À faire', '')}
        {compteurFiltre('termine', 'À contrôler', 'text-bleu')}
        {compteurFiltre('controle', 'Contrôlées', 'text-vert')}
      </div>
      {cases.length === 0 ? (
        <p className="mt-6 text-md text-encre-2">Aucune chambre enregistrée.</p>
      ) : (
        groupes.map((g) => (
          // Sans titre (un seul groupe), la section est nommée « Chambres » pour les lecteurs d'écran.
          <section
            key={String(g.etage)}
            aria-labelledby={g.titre ? `etage-${g.etage}` : undefined}
            aria-label={g.titre ? undefined : 'Chambres'}
            className="mt-5"
          >
            {g.titre && (
              <h2 id={`etage-${g.etage}`} className="text-sm font-extrabold tracking-[.05em] text-encre-2 uppercase">
                {g.titre}
              </h2>
            )}
            <ul className="mt-2 grid grid-cols-6 gap-x-1.5 gap-y-2.5 lg:grid-cols-12 lg:gap-x-2.5 lg:gap-y-3.5">
              {g.cases.map((c) => (
                <li key={c.chambreId}>
                  <CleChambre
                    chambreId={c.chambreId}
                    numero={c.numero}
                    menage={c.menage}
                    nbSignalements={signalementsDe(c.chambreId).length}
                    fuseau={fuseau}
                    estompee={!dansFiltre(c.menage)}
                    ouverte={ficheId === c.chambreId}
                    onOuvrir={() => setFicheId(c.chambreId)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      <p className="mt-4 flex flex-wrap gap-x-[18px] gap-y-1.5 text-sm text-encre-2">
        <span className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="h-[3px] w-4 rounded-sm bg-encre" />
          Départ
        </span>
        <span className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="size-3.5 rounded-full bg-etoile" />
          Signalement
        </span>
        <span className="inline-flex items-center gap-[7px]">
          <i aria-hidden="true" className="size-3.5 rounded-[4px] shadow-[inset_0_0_0_2px_var(--color-trait)]" />
          Pas de ménage
        </span>
      </p>
    </>
  )

  const liste = (
    <section aria-labelledby="titre-premier" className={large ? 'p-5' : 'mt-6'}>
      <h2 id="titre-premier" className="text-lg font-extrabold">
        À contrôler en premier
      </h2>
      <p className="mt-0.5 text-sm text-encre-2">Les départs d’abord, puis par heure de fin.</p>
      {enPremier.length > 0 ? (
        <ol className="mt-3 grid gap-2.5">
          {enPremier.map((m) => {
            const nb = signalementsDe(m.chambre_id).length
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => setFicheId(m.chambre_id)}
                  className="flex min-h-11 w-full items-center gap-3.5 rounded-md bg-blanc py-2.5 pr-3 pl-3.5 text-left shadow-[inset_0_0_0_1px_var(--color-trait)] hover:bg-fond"
                >
                  <Etiquette numero={m.numero} etat="termine" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <strong className="text-md">
                      Chambre {m.numero}
                      {m.type === 'depart' && ' '}
                      {m.type === 'depart' && (
                        <span className="ml-1 rounded-[6px] bg-encre px-2 py-0.5 text-xs font-extrabold tracking-[.03em] text-white uppercase">Départ</span>
                      )}
                    </strong>
                    <span className="text-sm text-encre-2">
                      {prenomDe(m.personne_id)}, terminée à {m.termine_a ? heure(m.termine_a, fuseau) : '…'}
                    </span>
                    {nb > 0 && (
                      <span className="inline-flex items-center gap-[5px] text-sm font-bold text-laiton">
                        <Icone nom="alerte" className="size-4" />
                        {nb > 1 ? `${nb} signalements` : '1 signalement'}
                      </span>
                    )}
                  </span>
                  <Icone nom="droite" className="size-5 text-encre-3" />
                </button>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="mt-3 text-md text-encre-2">Aucune chambre terminée en attente de contrôle.</p>
      )}
    </section>
  )

  const ficheOuverte = fiche && (
    <FicheControle
      // Une autre chambre = une fiche neuve (saisie remise à zéro).
      key={fiche.chambreId}
      numero={fiche.numero}
      typeChambre={fiche.typeChambre}
      menage={fiche.menage}
      prenom={fiche.menage ? prenomDe(fiche.menage.personne_id) : ''}
      signalements={signalementsDe(fiche.chambreId)}
      prenomDe={prenomDe}
      fuseau={fuseau}
      commentairesRapides={reglages?.commentaires_controle ?? []}
      actif={actif}
      enLigne={enLigne}
      enCote={large}
      onFermer={fermer}
      onValider={(note, commentaire) => (fiche.menage ? valider(fiche.menage, note, commentaire) : Promise.resolve(false))}
      onRenvoyer={(motif) => (fiche.menage ? renvoyerChambre(fiche.menage, motif) : Promise.resolve(false))}
    />
  )

  const entete = (
    <>
      <p className="mt-1 text-sm text-encre-2">{dateLongue(jour)}</p>
      <p className="mt-1.5 text-md">
        {nombres.termine > 0 ? <strong>{texteAControler(nombres.termine)}</strong> : <span className="text-encre-2">{texteAControler(0)}</span>}
      </p>
    </>
  )

  if (large) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-8">
        <div>
          {entete}
          {tableau}
        </div>
        {/* Colonne de droite : la fiche ouverte, sinon la liste à contrôler. Collée en haut quand la page défile.
            Simple bloc (pas de repère nommé) : la fiche et la liste sont chacune UNE région nommée par leur titre. */}
        <div
          className="sticky top-4 flex max-h-[calc(100dvh-160px)] min-h-[420px] flex-col self-start overflow-hidden rounded-lg bg-blanc shadow-[inset_0_0_0_1px_var(--color-trait)]"
        >
          {ficheOuverte || <div className="overflow-y-auto">{liste}</div>}
        </div>
      </div>
    )
  }

  return (
    <>
      {entete}
      {tableau}
      {liste}
      {ficheOuverte}
    </>
  )
}

