'use client'
// Onglet « Préparer la journée » de la direction : pour chaque chambre, le ménage du jour et la personne.
//
// Le brouillon vit dans la base (table `preparation`) : chaque changement appelle `preparer(...)` tout de suite,
// il survit donc à un rechargement et se voit depuis les autres appareils de la direction. Le personnel ne voit
// RIEN tant que « Envoyer aux équipes » n'est pas appuyé : `envoyerPreparation` recopie tout d'un coup et
// prévient chaque personne une seule fois.
//
// Changements rapides : ils passent par une file commune (preparer/file.ts), un par un, dans l'ordre des clics,
// même si l'on change de jour ou d'onglet entre-temps. Chacun s'affiche tout de suite ; la relecture de
// `preparation_du_jour` fait ensuite foi ; un refus revient en arrière avec le message du serveur.
// « Envoyer » attend son tour dans la même file et ne part pas si un changement cliqué avant lui a échoué :
// ce qui part est ce que la direction voyait.
// Un changement accepté par le serveur mais dont la relecture tarde reste affiché (couche « confirmé, en attente
// de lecture » de la file) jusqu'à ce qu'une lecture le montre ; « Envoyer » reste possible pendant ce temps.
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { useToast } from '@/composants/Toast'
import { annulerPreparation, envoyerPreparation, preparer } from '@/lib/actions'
import { avecDelai, DELAIS } from '@/lib/actions-ecran'
import { grouperParEtage } from '@/lib/etages'
import { dateLongue, FUSEAU_PAR_DEFAUT } from '@/lib/jour'
import { useReseau } from '@/lib/reseau'
import { useJourCourant, useJournee } from '@/lib/temps-reel'
import ChoixJour from './preparer/ChoixJour'
import { useFile, usePreparation } from './preparer/crochet'
import { filePreparation, suivreLecture, type ElementFile, type EnAttenteDeLecture, type Issue } from './preparer/file'
import LignePreparer, { idLigne, idPersonne, type LigneEcran } from './preparer/LignePreparer'
import PiedEnvoi from './preparer/PiedEnvoi'
import ResumeJour from './preparer/ResumeJour'
import {
  chambreRefusee,
  figerSiFaite,
  jourValide,
  MESSAGE_ENVOI_ANNULE,
  nouvelleValeur,
  resumer,
  texteEnvoi,
  textePied,
  texteReseau,
  titrePreparer,
  type Modif,
  type ValeurLigne,
} from './preparer/regles'

/** Au-delà de ce nombre de lignes en attente, « Annuler » demande confirmation. */
const ANNULER_SANS_CONFIRMER = 3

export default function Preparer() {
  const aujourdhui = useJourCourant()
  const params = useSearchParams()
  const router = useRouter()
  const chemin = usePathname()
  const file = useFile(filePreparation)
  const afficher = useToast()

  // Changements perdus faute de réseau : un seul message, une fois la file vide.
  useEffect(() => {
    if (file.occupee) return
    const n = filePreparation.prendreReseau()
    if (n > 0) afficher(texteReseau(n))
  }, [file.occupee, afficher])

  if (!aujourdhui) {
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }
  // Jour de l'adresse (?jour=AAAA-MM-JJ) ; absent, faux ou hors bornes : aujourd'hui.
  const jour = jourValide(params.get('jour'), aujourdhui) ?? aujourdhui
  const choisirJour = (j: string) =>
    router.replace(j === aujourdhui ? `${chemin}?onglet=preparer` : `${chemin}?onglet=preparer&jour=${j}`, { scroll: false })

  return (
    <div className="mt-4">
      {/* Pas de changement de jour tant que la file n'est pas vide. */}
      <ChoixJour jour={jour} aujourdhui={aujourdhui} bloque={file.occupee} onChoisir={choisirJour} />
      {/* Nouvelle clé = nouvel écran : un jour ne garde rien du précédent (confirmation, mémoire des personnes).
          La file, elle, est commune : elle continue au-dessus de ce changement. */}
      <PreparerJour key={jour} jour={jour} aujourdhui={aujourdhui} occupee={file.occupee} modifications={file.modifications} />
    </div>
  )
}

interface PropsPreparerJour {
  jour: string
  aujourdhui: string
  /** La file commune travaille encore (changements, envoi, annulation). */
  occupee: boolean
  /** Changements cliqués pas encore enregistrés (tous jours confondus). */
  modifications: ElementFile<ValeurLigne>[]
}

function PreparerJour({ jour, aujourdhui, occupee, modifications }: PropsPreparerJour) {
  const futur = jour !== aujourdhui
  const prep = usePreparation(jour)
  // Chambres (numéro, étage, type), lignes du jour chez le personnel et signalements.
  const journee = useJournee(jour)
  const { enLigne } = useReseau()
  const afficher = useToast()
  const fuseau = journee.reglages?.fuseau ?? FUSEAU_PAR_DEFAUT
  const prenomDe = (id: string) => prep.prenoms.get(id) ?? 'Personne'

  // Dernière personne proposée pour chaque chambre : « Rien » puis « Départ » la reprend.
  const proposees = useRef(new Map<string, string>())

  // Faux après le démontage (autre jour, autre onglet) : arrête les relectures de la couche « confirmé ».
  const monte = useRef(true)
  useEffect(() => {
    monte.current = true
    return () => {
      monte.current = false
    }
  }, [])

  const [envoiEnCours, setEnvoiEnCours] = useState(false)
  const verrouEnvoi = useRef(false) // lu tout de suite, avant tout rendu : un double clic n'envoie qu'une fois
  const [confirmer, setConfirmer] = useState(false)

  // Chambre à montrer après un envoi refusé. Le focus attend la fin de l'envoi : pendant l'envoi,
  // les champs sont désactivés et ne peuvent pas le recevoir.
  const [cible, setCible] = useState<string | null>(null)
  useEffect(() => {
    if (!cible || envoiEnCours) return
    const el = document.getElementById(idPersonne(cible)) ?? document.getElementById(idLigne(cible))
    el?.scrollIntoView({ block: 'center' })
    el?.focus({ preventScroll: true })
    setCible(null)
  }, [cible, envoiEnCours])

  // ── Lignes affichées : lecture du serveur + changements de la file ──
  const chambreDe = new Map(journee.chambres.map((c) => [c.id, c]))
  // L'état chez le personnel ne compte qu'aujourd'hui (un jour futur n'a ni chambre faite ni signalement).
  const menageDe = new Map(futur ? [] : journee.menages.map((m) => [m.chambre_id, m]))
  const enFile = new Map(modifications.map((m) => [m.cle, m.valeur]))
  const lignes: LigneEcran[] = prep.lignes.flatMap((l) => {
    const c = chambreDe.get(l.chambre_id)
    if (!c) return []
    const id = `${jour}|${l.chambre_id}`
    const ligne: LigneEcran = { ...l, ...enFile.get(id), id, numero: c.numero, etage: c.etage, type_chambre: c.type_chambre }
    return [figerSiFaite(ligne, menageDe.get(l.chambre_id) ?? null)]
  })

  useEffect(() => {
    for (const l of lignes) if (l.personne_id) proposees.current.set(l.chambre_id, l.personne_id)
  })

  if (prep.chargement || journee.chargement) {
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }

  const resume = resumer(lignes, prenomDe)
  const groupes = grouperParEtage(lignes)
  const nbSignalements = new Map<string, number>()
  if (!futur) for (const s of journee.signalements) nbSignalements.set(s.chambre_id, (nbSignalements.get(s.chambre_id) ?? 0) + 1)
  // Lignes figées hors ligne, pendant un envoi, et pendant la confirmation d'« Annuler ».
  const lignesActives = enLigne && !envoiEnCours && !confirmer

  // ── Un changement sur une ligne : il part dans la file, pour SON jour ──
  function modifier(l: LigneEcran, modif: Modif) {
    // Personne proposée avant (ou celle de la ligne chez le personnel), si elle peut encore recevoir des chambres.
    const candidate = proposees.current.get(l.chambre_id) ?? menageDe.get(l.chambre_id)?.personne_id ?? null
    const proposee = candidate && prep.employes.some((e) => e.id === candidate) ? candidate : null
    const valeur = nouvelleValeur(l, modif, proposee)
    const recharger = prep.recharger
    void filePreparation.modifier(l.id, valeur, async (): Promise<Issue | EnAttenteDeLecture> => {
      const r = await preparer(jour, l.chambre_id, valeur.choix, valeur.personne_id)
      if (r.ok) {
        // La ligne reste affichée par la file jusqu'à ce que la relecture la montre : pas de « clignotement ».
        const relire = () => avecDelai(recharger(), DELAIS.lectureMax)
        if (await relire()) return 'ok'
        // Relecture lente ou en échec : la valeur confirmée reste affichée, on relit toutes les 5 s jusqu'à la voir.
        return { lectureAppliquee: suivreLecture(relire, () => monte.current, DELAIS.nouvelEssai) }
      }
      if (r.raison === 'reseau') return 'reseau' // un seul message pour tous, quand la file est vide
      // Refus : message du serveur, et relecture pour montrer l'état réel. ('session' : renvoi à la connexion.)
      if (r.raison === 'refuse') {
        afficher(r.message)
        void recharger()
      }
      return 'refuse'
    })
  }

  // ── Envoyer aux équipes ──
  async function envoyer() {
    if (verrouEnvoi.current) return
    verrouEnvoi.current = true
    setEnvoiEnCours(true)
    setConfirmer(false)
    try {
      const dejaEnvoyee = prep.envoyeeA !== null
      // Dans la file : part après les changements cliqués avant, et seulement s'ils ont tous été enregistrés.
      const res = await filePreparation.envoyer(() => envoyerPreparation(jour))
      if (!res.lance) {
        afficher(MESSAGE_ENVOI_ANNULE)
        void prep.recharger()
      } else if (res.valeur.ok) {
        afficher(texteEnvoi({ futur, jour, prevenues: res.valeur.donnees, dejaEnvoyee }))
        void prep.recharger()
        void journee.recharger()
      } else {
        const r = res.valeur
        if (r.raison !== 'session') afficher(r.message)
        if (r.raison === 'refuse') {
          void prep.recharger()
          // « La chambre 103 n’a personne… » : on amène la chambre à l'écran et le focus sur sa personne.
          const numero = chambreRefusee(r.message)
          const visee = numero ? lignes.find((l) => l.numero === numero) : undefined
          if (visee) setCible(visee.chambre_id)
        }
      }
    } finally {
      // Toujours relâché, même si quelque chose lève une erreur : le bouton ne reste jamais bloqué.
      verrouEnvoi.current = false
      setEnvoiEnCours(false)
    }
  }

  // ── Annuler les changements en attente ──
  async function annuler() {
    if (resume.enAttente > ANNULER_SANS_CONFIRMER && !confirmer) {
      setConfirmer(true) // confirmation dans le pied, pas de fenêtre du navigateur
      return
    }
    if (verrouEnvoi.current) return
    verrouEnvoi.current = true
    setEnvoiEnCours(true)
    setConfirmer(false)
    try {
      const r = await filePreparation.apres(() => annulerPreparation(jour))
      if (r.ok) afficher('Changements annulés. Rien n’a été envoyé.')
      else if (r.raison !== 'session') afficher(r.message)
      void prep.recharger()
    } finally {
      verrouEnvoi.current = false
      setEnvoiEnCours(false)
    }
  }

  const jourCourt = dateLongue(jour)

  return (
    <>
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-xl leading-tight font-extrabold">{titrePreparer(jour, aujourdhui)}</h1>
        <p className="text-sm text-encre-2">{jourCourt}</p>
      </div>
      {futur && <p className="mt-1 text-md font-bold text-laiton">Les équipes verront cette liste le jour même.</p>}
      <p className="mt-2 max-w-[600px] text-sm text-encre-2">
        Pour chaque chambre : le ménage du jour, puis la personne qui s’en occupe. Rien ne part tant que vous n’avez pas
        appuyé sur « Envoyer aux équipes ».
      </p>
      {/* Compteurs en une ligne sur téléphone (la colonne de côté les montre sur ordinateur). */}
      <p className="mt-2 flex gap-4 text-sm text-encre-2 lg:hidden">
        <span>
          Départ <b className="text-encre">{resume.departs}</b>
        </span>
        <span>
          Recouche <b className="text-encre">{resume.recouches}</b>
        </span>
        <span>
          Rien <b className="text-encre">{resume.sans}</b>
        </span>
      </p>

      <div className="mt-4 grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {groupes.map((g) => (
            <section key={g.etage ?? 'autres'} aria-label={g.titre ?? undefined} className="mb-5">
              {g.titre && <h3 className="mx-1 mb-2 text-lg font-extrabold">{g.titre}</h3>}
              <ol className="grid gap-2">
                {g.cases.map((l) => (
                  <LignePreparer
                    key={l.id}
                    l={l}
                    menage={menageDe.get(l.chambre_id) ?? null}
                    nbSignalements={nbSignalements.get(l.chambre_id) ?? 0}
                    employes={prep.employes}
                    prenomDe={prenomDe}
                    fuseau={fuseau}
                    actif={lignesActives}
                    onModifier={(m) => modifier(l, m)}
                  />
                ))}
              </ol>
            </section>
          ))}
        </div>
        <ResumeJour resume={resume} titre={futur ? jourCourt : 'Aujourd’hui'} />
      </div>

      <PiedEnvoi
        etat={occupee ? 'Enregistrement…' : textePied({ enAttente: resume.enAttente, envoyeeA: prep.envoyeeA, fuseau, jour, aujourdhui })}
        enAttente={resume.enAttente}
        confirmer={confirmer}
        occupe={occupee || envoiEnCours}
        onAnnuler={() => void annuler()}
        onGarder={() => setConfirmer(false)}
        onEnvoyer={() => void envoyer()}
      />
    </>
  )
}
