'use client'
// Feuille « Signaler un problème » : des motifs à cocher d'abord, le détail (facultatif), une photo (facultative).
// « Envoyer » est possible avec au moins un motif OU une photo.
//
// Envoi avec photo, dans cet ordre :
//   1. la photo (déjà réduite à l'ajout) part dans le stockage ; si cela échoue, rien n'est envoyé et la feuille
//      reste ouverte avec la saisie ;
//   2. puis signaler() avec le chemin de la photo. Si cette étape échoue, la photo déposée reste dans le stockage
//      sans signalement (personne ne peut la supprimer depuis le navigateur) : le prochain essai la réutilise.
import { useEffect, useRef, useState } from 'react'
import Etiquette from '@/composants/Etiquette'
import Feuille from '@/composants/Feuille'
import Icone from '@/composants/Icone'
import Vignette from '@/composants/Vignette'
import { aujourdHui, signaler } from '@/lib/actions'
import { heure } from '@/lib/jour'
import type { MenageEcran, Signalement } from '@/lib/ordre'
import { deposer, peutEnvoyerSignalement, reduire } from '@/lib/photo'
import { useReseau } from '@/lib/reseau'
import { texteSignalement } from './LigneChambre'

const MOTIFS_MAX = 10 // limite du serveur
const DETAIL_MAX = 500 // limite du serveur

export interface PropsFeuilleSignaler {
  menage: MenageEcran
  /** Motifs proposés (reglages.motifs_signalement). */
  motifs: string[]
  /** Ce que l'employé a déjà signalé aujourd'hui sur cette chambre. */
  deja: Signalement[]
  fuseau: string
  onFermer(): void
  /** Appelé après un envoi réussi (la feuille est alors fermée par le parent). */
  onEnvoye(): void
}

/** Photo jointe : l'image réduite (celle qui sera envoyée) et son adresse locale pour l'aperçu. */
interface PhotoJointe {
  blob: Blob
  apercu: string
}

/** Icône appareil photo (tracé de la maquette). */
function IconePhoto() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  )
}

export default function FeuilleSignaler({ menage, motifs, deja, fuseau, onFermer, onEnvoye }: PropsFeuilleSignaler) {
  const { enLigne } = useReseau()
  const [choix, setChoix] = useState<string[]>([])
  const [detail, setDetail] = useState('')
  const [photo, setPhoto] = useState<PhotoJointe | null>(null)
  const [preparation, setPreparation] = useState(false) // réduction de la photo en cours
  const [etape, setEtape] = useState<null | 'photo' | 'signalement'>(null)
  const verrou = useRef(false) // lu tout de suite : un double appui sur « Envoyer » n'envoie qu'un signalement
  const [erreur, setErreur] = useState<string | null>(null)
  // Chemin de la photo déjà déposée (si signaler a échoué ensuite) : un nouvel essai ne la redépose pas.
  const depose = useRef<{ blob: Blob; chemin: string } | null>(null)

  // L'adresse locale de l'aperçu est libérée quand la photo change ou quand la feuille se ferme.
  useEffect(() => {
    if (!photo) return
    return () => URL.revokeObjectURL(photo.apercu)
  }, [photo])

  const basculer = (motif: string) =>
    setChoix((avant) => (avant.includes(motif) ? avant.filter((m) => m !== motif) : [...avant, motif]))

  async function choisirPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const fichier = e.target.files?.[0]
    e.target.value = '' // la même photo peut être choisie de nouveau après « Retirer la photo »
    if (!fichier) return
    setErreur(null)
    setPreparation(true)
    try {
      const blob = await reduire(fichier)
      setPhoto({ blob, apercu: URL.createObjectURL(blob) })
    } catch (err) {
      setErreur(err instanceof Error ? err.message : 'Cette photo ne peut pas être lue.')
    } finally {
      setPreparation(false)
    }
  }

  const pret = peutEnvoyerSignalement(choix.length, photo !== null)

  async function envoyer() {
    if (verrou.current || !pret || preparation) return
    verrou.current = true
    setErreur(null)
    try {
      let chemin: string | null = null
      if (photo) {
        if (depose.current?.blob === photo.blob) {
          chemin = depose.current.chemin
        } else {
          setEtape('photo')
          const jour = await aujourdHui() // jour de l'hôtel, donné par le serveur
          if (!jour.ok) {
            if (jour.raison !== 'session') setErreur(jour.message)
            return
          }
          const d = await deposer(photo.blob, menage.chambre_id, jour.donnees)
          if (!d.ok) {
            if (d.raison !== 'session') setErreur(d.message)
            return
          }
          chemin = d.donnees
          depose.current = { blob: photo.blob, chemin }
        }
      }
      setEtape('signalement')
      const r = await signaler(menage.chambre_id, choix, detail.trim() || null, chemin)
      if (r.ok) {
        onEnvoye()
        return
      }
      // Refus du serveur (par exemple « Photo invalide. » après minuit) : le prochain essai redépose la photo.
      if (r.raison === 'refuse') depose.current = null
      if (r.raison !== 'session') setErreur(r.message)
    } finally {
      verrou.current = false
      setEtape(null)
    }
  }

  const occupe = etape !== null || preparation

  return (
    <Feuille
      idTitre="titre-signal"
      retour="Mes chambres"
      onFermer={onFermer}
      pied={
        <>
          {/* Le bandeau du haut est caché par la feuille : l'absence de réseau est dite ici. */}
          {!enLigne && <p className="mb-2 text-center text-sm font-bold text-rouge">Pas de connexion</p>}
          <p role="status" className="mb-2 text-center text-sm font-bold text-encre-2 empty:hidden">
            {etape === 'photo' ? 'Envoi de la photo…' : ''}
          </p>
          <button
            type="button"
            onClick={() => void envoyer()}
            disabled={!pret || occupe || !enLigne}
            className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-md bg-encre px-[18px] text-lg font-bold text-white hover:bg-encre-survol disabled:cursor-not-allowed disabled:bg-encre-3"
          >
            <Icone nom="alerte" />
            Envoyer
          </button>
        </>
      }
    >
      <div className="flex items-center gap-4 px-5 pt-1.5 pb-[18px]">
        <Etiquette numero={menage.numero} etat={menage.statut} taille="grande" />
        <div>
          <h2 id="titre-signal" className="text-xl leading-tight font-extrabold">
            Signaler un problème
          </h2>
          <p className="text-md text-encre-2">Chambre {menage.numero}. La direction le voit tout de suite.</p>
        </div>
      </div>

      <div className="mx-4 mb-3.5 rounded-md bg-blanc p-4 shadow-[inset_0_0_0_1px_var(--color-trait)]">
        <fieldset>
          <legend className="mb-3 text-md font-extrabold">Quel problème ?</legend>
          <div className="flex flex-wrap gap-2">
            {motifs.map((motif) => {
              const coche = choix.includes(motif)
              return (
                <button
                  key={motif}
                  type="button"
                  aria-pressed={coche}
                  disabled={!coche && choix.length >= MOTIFS_MAX}
                  onClick={() => basculer(motif)}
                  className={`min-h-11 rounded-sm px-3.5 py-2 text-sm font-semibold ${
                    coche ? 'bg-encre text-white' : 'bg-blanc shadow-[inset_0_0_0_1px_var(--color-encre-3)]'
                  }`}
                >
                  {motif}
                </button>
              )
            })}
          </div>
        </fieldset>
        <label htmlFor="detail-signal" className="sr-only">
          Détail
        </label>
        <textarea
          id="detail-signal"
          value={detail}
          maxLength={DETAIL_MAX}
          onChange={(e) => setDetail(e.target.value)}
          placeholder="Ajouter un détail (facultatif)"
          className="mt-3 block min-h-[84px] w-full resize-y rounded-sm border border-encre-3 bg-blanc p-3 text-md"
        />

        {/* Photo : sur téléphone, le champ ouvre directement l'appareil photo (capture="environment"). */}
        <div className="mt-3 flex min-h-12 items-center gap-3">
          {photo ? (
            <>
              {/* <img> simple : image locale (adresse blob:), pas une image du site. */}
              <img src={photo.apercu} alt="Photo jointe" className="h-12 w-16 flex-none rounded-sm object-cover shadow-[inset_0_0_0_1px_var(--color-trait)]" />
              <span className="text-sm font-bold">Photo jointe</span>
              <button
                type="button"
                onClick={() => {
                  setPhoto(null)
                  depose.current = null
                }}
                disabled={occupe}
                className="ml-auto min-h-11 rounded-sm px-3 text-sm font-bold underline underline-offset-2 hover:bg-fond disabled:text-encre-3"
              >
                Retirer la photo
              </button>
            </>
          ) : (
            <label
              className={`inline-flex min-h-12 items-center gap-2 rounded-md bg-blanc px-4 text-md font-bold shadow-[inset_0_0_0_1px_var(--color-encre-3)] focus-within:outline-3 focus-within:outline-focus hover:bg-fond ${
                occupe ? 'cursor-wait opacity-60' : 'cursor-pointer'
              }`}
            >
              <IconePhoto />
              Ajouter une photo
              <input
                type="file"
                accept="image/*"
                capture="environment"
                disabled={occupe}
                onChange={(e) => void choisirPhoto(e)}
                className="sr-only"
              />
            </label>
          )}
          {preparation && (
            <span role="status" className="text-sm text-encre-2">
              Préparation de la photo…
            </span>
          )}
        </div>

        {erreur && (
          <p role="alert" className="mt-3 text-sm font-bold text-rouge">
            {erreur}
          </p>
        )}
      </div>

      {deja.length > 0 && (
        <div className="mx-4 mb-3.5 rounded-md bg-blanc p-4 shadow-[inset_0_0_0_1px_var(--color-trait)]">
          <h3 className="mb-3 text-md font-extrabold">Déjà signalé aujourd’hui</h3>
          <ol className="grid gap-2.5">
            {deja.map((s) => (
              <li key={s.id} className="grid grid-cols-[64px_1fr_auto] items-start gap-2 text-sm">
                <time dateTime={s.cree_a} className="whitespace-nowrap text-encre-2">
                  {heure(s.cree_a, fuseau)}
                </time>
                <span>{texteSignalement(s)}</span>
                {s.photo_chemin && <Vignette chemin={s.photo_chemin} numero={menage.numero} />}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Feuille>
  )
}
