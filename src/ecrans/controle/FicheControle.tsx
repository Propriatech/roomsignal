'use client'
// Fiche d'une chambre pour la contrôleuse : qui l'a faite, quand, les signalements, puis la note (1 à 3 étoiles),
// le commentaire, « Valider le contrôle » ou « À reprendre » avec un motif.
// Téléphone : feuille qui monte du bas (composant Feuille). Ordinateur : panneau de côté (`enCote`).
//
// La fiche se recalcule à chaque rendu à partir de la ligne lue (temps réel, relecture après un refus).
// Si la chambre a changé d'état depuis le début d'une saisie (l'employé annule « Terminé », quelqu'un d'autre
// contrôle ou renvoie), la saisie est remplacée par un court message, calculé PENDANT le rendu (saisiePerimee) :
// on ne propose jamais « Valider » sur une chambre qui n'est plus terminée.
import { useEffect, useRef, useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Feuille from '@/composants/Feuille'
import Icone from '@/composants/Icone'
import { Etoiles } from '@/composants/Statut'
import Vignette from '@/composants/Vignette'
import { texteSignalement } from '@/ecrans/employe/LigneChambre'
import { etatMenage } from '@/lib/etat-menage'
import { heure } from '@/lib/jour'
import type { MenageEcran, Signalement } from '@/lib/ordre'
import { pluriel } from '@/lib/texte'
import ChoixNote from './ChoixNote'
import { useMaintenant } from './crochets'
import PanneauCote from './PanneauCote'
import { composerCommentaire, decomposerCommentaire, saisiePerimee } from './regles'

const TEXTE_MAX = 500 // limite du serveur (commentaire et motif)

/** Saisie en cours : sur une chambre terminée (contrôle) ou contrôlée (« Modifier »). */
interface Saisie {
  base: 'termine' | 'controle'
  note: number | null
  rapides: string[]
  texte: string
  /** null : notation ; texte : la zone « motif de la reprise » est ouverte. */
  motif: string | null
}

type Statut = MenageEcran['statut']

const saisieVide = (): Saisie => ({ base: 'termine', note: null, rapides: [], texte: '', motif: null })

export interface PropsFicheControle {
  numero: string
  typeChambre: string | null
  /** Ligne du jour (avec les changements optimistes), null : pas de ménage aujourd'hui. */
  menage: MenageEcran | null
  /** Prénom de la personne de la chambre. */
  prenom: string
  /** Signalements du jour sur cette chambre. */
  signalements: Signalement[]
  prenomDe(personneId: string): string
  fuseau: string
  /** reglages.commentaires_controle */
  commentairesRapides: string[]
  /** Faux hors ligne ou pendant une action : les boutons d'envoi sont désactivés. */
  actif: boolean
  /** Faux hors ligne : « Pas de connexion » est dit dans le pied (le bandeau du haut est caché par la feuille). */
  enLigne: boolean
  /** Ordinateur : panneau de côté au lieu d'une feuille. */
  enCote: boolean
  onFermer(): void
  /** Renvoie vrai si le contrôle est enregistré. */
  onValider(note: number, commentaire: string): Promise<boolean>
  /** Renvoie vrai si la chambre est renvoyée (le parent ferme alors la fiche). */
  onRenvoyer(motif: string): Promise<boolean>
}

export default function FicheControle(p: PropsFicheControle) {
  const { menage: m, fuseau } = p
  const statut = m?.statut ?? null
  // Ce que la contrôleuse a saisi. Ouverte sur une chambre terminée : brouillon vide tout de suite, pour qu'un
  // changement d'état pendant qu'elle regarde soit signalé.
  const [brouillon, setBrouillon] = useState<Saisie | null>(() => (statut === 'termine' ? saisieVide() : null))
  // Statut que NOTRE action en cours va donner (changement optimiste) : ce n'est pas un changement venu d'ailleurs.
  const [enVol, setEnVol] = useState<Statut | null>(null)
  const envoi = useRef(false) // lu tout de suite : un double appui n'envoie rien
  const zoneMotif = useRef<HTMLTextAreaElement>(null)

  // Une chambre terminée propose toujours la notation, même si rien n'est encore saisi.
  const saisieBrute = brouillon ?? (statut === 'termine' ? saisieVide() : null)
  // La chambre a-t-elle changé d'état depuis le début de la saisie ? Calculé à chaque rendu : impossible à « sauter ».
  const perime = saisieBrute ? saisiePerimee(saisieBrute.base, statut, enVol) : null
  const saisie = perime ? null : saisieBrute

  // Vrai quand la zone « Motif de la reprise » est affichée : le focus y va à l'ouverture.
  const motifOuvert = saisie !== null && saisie.motif !== null
  useEffect(() => {
    if (motifOuvert) zoneMotif.current?.focus()
  }, [motifOuvert])

  const changer = (champs: Partial<Saisie>) => setBrouillon((b) => ({ ...(b ?? saisieBrute ?? saisieVide()), ...champs }))
  const commentaire = saisie ? composerCommentaire(saisie.rapides, saisie.texte) : ''
  const tropLong = commentaire.length > TEXTE_MAX
  const motif = saisie?.motif?.trim() ?? ''
  const motifTropLong = motif.length > TEXTE_MAX

  /** Lance une action : `attendu` = statut que la base donnera si elle réussit. */
  async function envoyer(attendu: Statut, action: () => Promise<boolean>) {
    if (envoi.current) return false
    envoi.current = true
    setEnVol(attendu)
    const ok = await action()
    envoi.current = false
    setEnVol(null)
    return ok
  }

  async function valider() {
    if (!saisie || saisie.note === null || tropLong) return
    const note = saisie.note
    if (await envoyer('controle', () => p.onValider(note, commentaire))) setBrouillon(null) // la fiche montre « Contrôle validé »
  }

  async function renvoyer() {
    if (!motif || motifTropLong) return
    await envoyer('afaire', () => p.onRenvoyer(motif)) // réussite : le parent ferme la fiche ; échec : la saisie reste
  }

  function modifier() {
    if (!m) return
    const { rapides, texte } = decomposerCommentaire(m.commentaire, p.commentairesRapides)
    setBrouillon({ base: 'controle', note: m.note, rapides, texte, motif: null })
  }

  // ───── Sous-titre (« Ana, départ, Double, terminée à 10 h 12 ») ─────
  const morceaux = m ? [p.prenom, m.type === 'depart' ? 'départ' : 'recouche'] : []
  if (p.typeChambre) morceaux.push(p.typeChambre)
  const e = etatMenage(m)
  if (!m) morceaux.push('Pas de ménage aujourd’hui')
  else if (m.statut !== 'afaire') morceaux.push(m.termine_a ? `terminée à ${heure(m.termine_a, fuseau)}` : 'terminée')
  else morceaux.push(e === 'reprise' ? 'à reprendre' : e === 'client' ? 'client présent' : 'pas encore terminée')

  const retour = p.enCote ? 'Fermer la fiche' : 'Tableau'
  const boutonRetour = (
    <button
      type="button"
      onClick={p.onFermer}
      className="min-h-[60px] flex-1 rounded-md bg-blanc px-4 text-lg font-bold shadow-[inset_0_0_0_1px_var(--color-encre-3)] hover:bg-fond"
    >
      {p.enCote ? 'Fermer' : 'Retour au tableau'}
    </button>
  )

  // ───── Corps ─────
  const blocSignalements =
    p.signalements.length > 0 ? (
      <div className="mx-4 mb-3.5 rounded-md bg-laiton-clair p-4 shadow-[inset_0_0_0_2px_var(--color-laiton)]">
        <h3 className="mb-3 flex items-center gap-1.5 text-md font-extrabold text-laiton">
          <Icone nom="alerte" />
          Signalé par {[...new Set(p.signalements.map((s) => p.prenomDe(s.personne_id)))].join(' et ')}
        </h3>
        <ol className="grid gap-2.5">
          {p.signalements.map((s) => (
            <li key={s.id} className="grid grid-cols-[64px_1fr_auto] items-start gap-2 text-sm">
              <time dateTime={s.cree_a} className="whitespace-nowrap text-encre-2">
                {heure(s.cree_a, fuseau)}
              </time>
              <span>{texteSignalement(s)}</span>
              {s.photo_chemin && <Vignette chemin={s.photo_chemin} numero={p.numero} />}
            </li>
          ))}
        </ol>
      </div>
    ) : null

  let corps: React.ReactNode
  let pied: React.ReactNode
  const carte = 'mx-4 mb-3.5 rounded-md bg-blanc p-4 shadow-[inset_0_0_0_1px_var(--color-trait)]'

  if (saisie && saisie.motif !== null) {
    // ── Motif de la reprise ──
    corps = (
      <>
        {blocSignalements}
        <div className={carte}>
          <label htmlFor="motif-reprise" className="mb-1 block text-md font-extrabold">
            Motif de la reprise
          </label>
          <p id="motif-aide" className="mb-3 text-sm text-encre-2">
            {p.prenom} le verra en haut de sa liste.
          </p>
          <textarea
            ref={zoneMotif}
            id="motif-reprise"
            required
            aria-required="true"
            aria-describedby="motif-aide"
            value={saisie.motif}
            maxLength={TEXTE_MAX}
            onChange={(ev) => changer({ motif: ev.target.value })}
            className="block min-h-[100px] w-full resize-y rounded-sm border border-encre-3 bg-blanc p-3 text-md"
          />
        </div>
      </>
    )
    pied = (
      <div className="flex gap-2.5">
        <button
          type="button"
          onClick={() => changer({ motif: null })}
          className="min-h-[60px] flex-1 rounded-md bg-blanc px-4 text-lg font-bold shadow-[inset_0_0_0_1px_var(--color-encre-3)] hover:bg-fond"
        >
          Annuler
        </button>
        <button
          type="button"
          disabled={!p.actif || !motif || motifTropLong}
          onClick={() => void renvoyer()}
          className="flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-md bg-rouge px-4 text-lg font-bold text-white disabled:cursor-not-allowed disabled:bg-encre-3"
        >
          <Icone nom="reprendre" />
          Renvoyer à {p.prenom}
        </button>
      </div>
    )
  } else if (saisie) {
    // ── Notation ──
    corps = (
      <>
        {blocSignalements}
        <div className={carte}>
          <h3 id="titre-note" className="mb-3 text-md font-extrabold">
            Note
          </h3>
          <ChoixNote idTitre="titre-note" note={saisie.note} onChoisir={(note) => changer({ note })} />
          <p className="mt-2.5 text-sm text-encre-2">
            {saisie.note ? `${pluriel(saisie.note, 'étoile', 'étoiles')} sur 3` : 'Touchez une étoile pour noter.'}
          </p>
        </div>
        <div className={carte}>
          <fieldset>
            <legend className="mb-3 text-md font-extrabold">Commentaire</legend>
            <div className="flex flex-wrap gap-2">
              {p.commentairesRapides.map((c) => {
                const coche = saisie.rapides.includes(c)
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={coche}
                    // Dans l'ordre des réglages, quel que soit l'ordre des appuis : le texte enregistré reste stable.
                    onClick={() =>
                      changer({
                        rapides: coche ? saisie.rapides.filter((x) => x !== c) : p.commentairesRapides.filter((x) => x === c || saisie.rapides.includes(x)),
                      })
                    }
                    className={`min-h-11 rounded-sm px-3.5 py-2 text-sm font-semibold ${
                      coche ? 'bg-encre text-white' : 'bg-blanc shadow-[inset_0_0_0_1px_var(--color-encre-3)]'
                    }`}
                  >
                    {c}
                  </button>
                )
              })}
            </div>
          </fieldset>
          <label htmlFor="commentaire-libre" className="sr-only">
            Commentaire libre
          </label>
          <textarea
            id="commentaire-libre"
            value={saisie.texte}
            maxLength={TEXTE_MAX}
            aria-invalid={tropLong || undefined}
            aria-describedby={tropLong ? 'commentaire-long' : undefined}
            onChange={(ev) => changer({ texte: ev.target.value })}
            placeholder="Ajouter un détail (facultatif)"
            className="mt-3 block min-h-[84px] w-full resize-y rounded-sm border border-encre-3 bg-blanc p-3 text-md"
          />
          {tropLong && (
            <p id="commentaire-long" className="mt-2 text-sm font-bold text-rouge">
              Texte trop long (500 caractères au plus).
            </p>
          )}
        </div>
      </>
    )
    pied = (
      <>
        <HeureAuto fuseau={fuseau} />
        <div className="mt-2.5 flex gap-2.5">
          <button
            type="button"
            disabled={!p.actif}
            // Pré-rempli avec le commentaire saisi, coupé à la limite du serveur.
            onClick={() => changer({ motif: composerCommentaire(saisie.rapides, saisie.texte).slice(0, TEXTE_MAX) })}
            className="flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-md bg-blanc px-3 text-lg font-bold shadow-[inset_0_0_0_1px_var(--color-encre-3)] hover:bg-fond disabled:opacity-50"
          >
            <Icone nom="reprendre" />À reprendre
          </button>
          <button
            type="button"
            disabled={!p.actif || saisie.note === null || tropLong}
            onClick={() => void valider()}
            className="flex min-h-[60px] flex-1 items-center justify-center gap-2 rounded-md bg-encre px-3 text-lg leading-tight font-bold text-white hover:bg-encre-survol disabled:cursor-not-allowed disabled:bg-encre-3"
          >
            <Icone nom="check" />
            Valider le contrôle
          </button>
        </div>
      </>
    )
  } else if (m && m.statut === 'controle') {
    // ── Contrôle validé ──
    corps = (
      <>
        <div className={`${carte} flex gap-3`}>
          <Icone nom="valide" className="size-8 text-vert" />
          <div>
            <h3 className="text-md font-extrabold">Contrôle validé</h3>
            {m.controle_a && <strong className="block text-xl text-vert">{heure(m.controle_a, fuseau)}</strong>}
            <p className="text-sm text-encre-2">Heure enregistrée automatiquement.</p>
          </div>
        </div>
        <div className={carte}>
          {m.note !== null && (
            <p className="mb-2.5 flex items-center gap-2.5">
              <Etoiles note={m.note} />
              <span aria-hidden="true">{pluriel(m.note, 'étoile', 'étoiles')} sur 3</span>
            </p>
          )}
          {m.commentaire ? <p className="text-md">« {m.commentaire} »</p> : <p className="text-md text-encre-2">Pas de commentaire.</p>}
        </div>
        {blocSignalements}
      </>
    )
    pied = (
      <div className="flex gap-2.5">
        <button
          type="button"
          disabled={!p.actif}
          onClick={modifier}
          className="min-h-[60px] flex-1 rounded-md bg-blanc px-4 text-lg font-bold shadow-[inset_0_0_0_1px_var(--color-encre-3)] hover:bg-fond disabled:opacity-50"
        >
          Modifier
        </button>
        {boutonRetour}
      </div>
    )
  } else {
    // ── À faire, ou pas de ménage : rien à contrôler ──
    let texte: string
    if (!m) texte = 'Cette chambre n’est pas dans la liste du jour. La direction peut l’ajouter depuis « Préparer la journée ».'
    else if (e === 'client' && m.client_present_a)
      texte = `${p.prenom} a trouvé un client dans la chambre à ${heure(m.client_present_a, fuseau)}. Elle y repassera en fin de liste.`
    else if (e === 'reprise')
      texte = `Renvoyée à ${p.prenom}${m.reprise_a ? ` à ${heure(m.reprise_a, fuseau)}` : ''} : ${m.reprise_motif}. Elle reviendra ici dès qu’elle repassera en « Terminée ».`
    else texte = `${p.prenom} n’a pas encore terminé cette chambre. Elle pourra être contrôlée dès qu’elle passera en « Terminée ».`
    corps = (
      <>
        {blocSignalements}
        <div className={carte}>
          <p className="text-md">{texte}</p>
        </div>
      </>
    )
    pied = <div className="flex">{boutonRetour}</div>
  }

  const contenu = (
    <>
      <div className="flex items-center gap-4 px-5 pt-1.5 pb-[18px]">
        <Etiquette numero={p.numero} etat={m ? m.statut : 'libre'} taille="grande" />
        <div>
          <h2 id="titre-fiche" className="text-xl leading-tight font-extrabold">
            Chambre {p.numero}
          </h2>
          <p className="text-md text-encre-2">{morceaux.join(', ')}</p>
        </div>
      </div>
      {/* Message quand la chambre a changé pendant la saisie (annoncé aux lecteurs d'écran). */}
      <div role="status">
        {perime && (
          <p className="mx-4 mb-3.5 rounded-md bg-blanc p-4 text-md font-bold shadow-[inset_0_0_0_2px_var(--color-encre)]">{perime}</p>
        )}
      </div>
      {corps}
    </>
  )

  // Hors ligne : dit dans le pied même (sur téléphone, le bandeau du haut est caché par le voile de la feuille).
  const piedComplet = (
    <>
      {/* Zone d'annonce toujours présente : le message est lu dès qu'il apparaît. */}
      <div role="status">
        {!p.enLigne && (
          <p className="mb-2.5 flex items-center gap-1.5 text-sm font-bold">
            <Icone nom="alerte" className="size-[18px] text-laiton" />
            Pas de connexion. Les actions reprendront dès le retour du réseau.
          </p>
        )}
      </div>
      {pied}
    </>
  )

  if (!p.enCote) {
    return (
      <Feuille idTitre="titre-fiche" retour={retour} onFermer={p.onFermer} pied={piedComplet}>
        {contenu}
      </Feuille>
    )
  }
  return <PanneauCote onFermer={p.onFermer} pied={piedComplet}>{contenu}</PanneauCote>
}

/** « Heure enregistrée automatiquement : 10 h 42 » (heure de l'hôtel, rafraîchie). */
function HeureAuto({ fuseau }: { fuseau: string }) {
  const maintenant = useMaintenant()
  return (
    <p className="flex items-center gap-1.5 text-sm text-encre-2">
      <Icone nom="horloge" className="size-[18px]" />
      <span>
        Heure enregistrée automatiquement&nbsp;: <strong className="text-encre">{heure(maintenant.toISOString(), fuseau)}</strong>
      </span>
    </p>
  )
}
