'use client'
// Écran de l'employé (pensé pour le téléphone) : la liste des chambres du jour et un grand bouton « Terminé ».
//
// Les actions (« Terminé », « Client présent », « Annuler ») passent par useExecuter (src/lib/actions-ecran.ts) :
// changement optimiste, appel, relecture, retour arrière en cas d'échec, une seule action à la fois.
import { useEffect, useRef, useState } from 'react'
import Icone from '@/composants/Icone'
import Jauge from '@/composants/Jauge'
import { useToast } from '@/composants/Toast'
import { annulerTerminer, clientPresent as appelerClientPresent, terminer } from '@/lib/actions'
import { useExecuter } from '@/lib/actions-ecran'
import { dateLongue, FUSEAU_PAR_DEFAUT, heure, horodatage } from '@/lib/jour'
import { clientPresent, ordonner, type MenageEcran } from '@/lib/ordre'
import { useReseau } from '@/lib/reseau'
import { useSession } from '@/lib/session'
import { useJourCourant, useJournee } from '@/lib/temps-reel'
import FeuilleSignaler from './FeuilleSignaler'
import LigneChambre from './LigneChambre'
import ListeDemain from './ListeDemain'

const DUREE_ANNULER = 6000

export default function EcranEmploye() {
  const { personne } = useSession()
  const jour = useJourCourant()
  const { menages, signalements, reglages, chargement, recharger } = useJournee(jour)
  const { enLigne } = useReseau()
  const afficher = useToast()
  // Pied désactivé pendant une action (`occupe`) ; `appliquer` pose les changements optimistes sur les lignes lues.
  const { executer, occupe, appliquer } = useExecuter<MenageEcran>({ recharger })
  const [choisieId, setChoisieId] = useState<string | null>(null)
  const [signaleeId, setSignaleeId] = useState<string | null>(null)

  const fuseau = reglages?.fuseau ?? FUSEAU_PAR_DEFAUT

  // Mes lignes du jour, avec les changements en attente, rangées comme la vue.
  const miennes = ordonner(appliquer(menages.filter((m) => m.personne_id === personne?.id)))
  const afaire = miennes.filter((m) => m.statut === 'afaire')
  const faites = miennes.filter((m) => m.statut !== 'afaire')
  const controlees = faites.filter((m) => m.statut === 'controle').length
  // La chambre du bouton « Terminé » : celle touchée par l'employé, sinon la première à faire.
  const choisie = afaire.find((m) => m.id === choisieId) ?? afaire[0] ?? null
  const signalee = miennes.find((m) => m.id === signaleeId) ?? null
  const mesSignalements = (chambreId: string) =>
    signalements.filter((s) => s.chambre_id === chambreId && s.personne_id === personne?.id)

  // Les rappels (toast « Annuler ») lisent la journée la plus récente, pas celle de leur création.
  const dernieres = useRef(miennes)
  useEffect(() => {
    dernieres.current = miennes
  })

  async function annuler(m: MenageEcran) {
    const ok = await executer(m.id, { statut: 'afaire', termine_a: null }, () => annulerTerminer(m.id), true)
    if (ok) setChoisieId(m.id)
  }

  async function terminerChambre(m: MenageEcran) {
    const maintenant = horodatage()
    const ok = await executer(m.id, { statut: 'termine', termine_a: maintenant }, () => terminer(m.id))
    if (!ok) return
    // L'heure enregistrée par la base, une fois relue.
    const relue = dernieres.current.find((x) => x.id === m.id)?.termine_a ?? maintenant
    afficher(`Chambre ${m.numero} terminée à ${heure(relue, fuseau)}.`, {
      duree: DUREE_ANNULER,
      action: { libelle: 'Annuler', faire: () => void annuler(m) },
    })
  }

  async function basculerClient(m: MenageEcran) {
    const present = !clientPresent(m)
    const ok = await executer(
      m.id,
      { client_present_a: present ? horodatage() : null },
      () => appelerClientPresent(m.id, present),
    )
    if (!ok) return
    if (present) {
      setChoisieId(null) // la chambre part en fin de liste : la suivante est proposée
      afficher(`Chambre ${m.numero} mise en fin de liste. La contrôleuse est prévenue.`)
    } else {
      afficher(`Chambre ${m.numero} : le client est parti, vous pouvez la faire.`)
    }
  }

  // Hauteur du pied fixe : réservée en bas de la liste et sous les messages (toasts).
  const pied = useRef<HTMLDivElement>(null)
  const [hauteurPied, setHauteurPied] = useState(0)
  const aUnPied = choisie !== null
  useEffect(() => {
    const el = pied.current
    if (!el) {
      setHauteurPied(0)
      return
    }
    const mesurer = () => setHauteurPied(el.offsetHeight)
    mesurer()
    const obs = new ResizeObserver(mesurer)
    obs.observe(el)
    return () => obs.disconnect()
  }, [aUnPied])
  useEffect(() => {
    document.documentElement.style.setProperty('--hauteur-pied', `${hauteurPied}px`)
    return () => {
      document.documentElement.style.removeProperty('--hauteur-pied')
    }
  }, [hauteurPied])

  if (!jour || chargement) {
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }

  const piedActif = enLigne && !occupe

  return (
    <>
      <p className="mt-1 text-sm text-encre-2">{dateLongue(jour)}</p>
      {miennes.length > 0 && (
        <>
          <p className="mt-1.5 text-md text-encre-2">
            <strong className="text-encre">
              {faites.length} sur {miennes.length}
            </strong>{' '}
            chambres faites
          </p>
          <Jauge className="mt-2.5" controlees={controlees} terminees={faites.length - controlees} total={miennes.length} />
        </>
      )}

      {miennes.length === 0 ? (
        <p className="mt-6 rounded-md bg-blanc p-[18px] text-md shadow-[inset_0_0_0_1px_var(--color-trait)]">
          Aucune chambre pour vous aujourd’hui.
        </p>
      ) : (
        <>
          <section aria-labelledby="titre-afaire" className="mt-6">
            <h2 id="titre-afaire" className="flex items-baseline gap-2 text-lg font-extrabold">
              À faire <span className="text-md font-semibold text-encre-2">{afaire.length}</span>
            </h2>
            <p className="mt-0.5 text-sm text-encre-2">Dans l’ordre fixé par l’hôtel. Les départs d’abord.</p>
            {afaire.length > 0 ? (
              <ol className="mt-3 grid gap-2.5">
                {afaire.map((m) => (
                  <li key={m.id}>
                    <LigneChambre
                      menage={m}
                      signalements={mesSignalements(m.chambre_id)}
                      fuseau={fuseau}
                      choisie={m.id === choisie?.id}
                      onChoisir={() => setChoisieId(m.id)}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <div className="mt-3 flex items-center gap-3.5 rounded-md bg-blanc p-[18px] text-vert shadow-[inset_0_0_0_1px_var(--color-trait)]">
                <Icone nom="valide" className="size-10" />
                <p className="text-md text-encre">
                  <strong>Toutes vos chambres sont faites.</strong>
                  <br />
                  La contrôleuse va passer vérifier.
                </p>
              </div>
            )}
          </section>

          {faites.length > 0 && (
            <section aria-labelledby="titre-faites" className="mt-6">
              <h2 id="titre-faites" className="flex items-baseline gap-2 text-lg font-extrabold">
                Déjà faites <span className="text-md font-semibold text-encre-2">{faites.length}</span>
              </h2>
              <ol className="mt-3 grid gap-2.5">
                {faites.map((m) => (
                  <li key={m.id}>
                    <LigneChambre menage={m} signalements={mesSignalements(m.chambre_id)} fuseau={fuseau} choisie={false} />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}

      {personne && <ListeDemain jour={jour} personneId={personne.id} />}

      {/* Place réservée sous la liste : le pied fixe ne cache jamais la dernière ligne. */}
      <div aria-hidden="true" style={{ height: hauteurPied }} />

      {choisie && (
        // Pas de <footer> ici : dans <main>, son nom serait ignoré ; un groupe nommé l'est bien.
        <div
          ref={pied}
          role="group"
          className="fixed inset-x-0 bottom-0 z-30 bg-fond shadow-[0_-1px_0_var(--color-trait)]"
          aria-label={`Actions pour la chambre ${choisie.numero}`}
        >
          <div className="mx-auto flex max-w-[720px] gap-2.5 px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))]">
            <div className="grid w-[150px] flex-none gap-1.5">
              <button
                type="button"
                disabled={!piedActif}
                onClick={() => setSignaleeId(choisie.id)}
                className="flex min-h-11 items-center gap-1.5 rounded-sm bg-blanc px-2.5 text-sm font-bold whitespace-nowrap shadow-[inset_0_0_0_1px_var(--color-encre-3)] disabled:opacity-50"
              >
                <Icone nom="alerte" className="size-5 text-laiton" />
                Signaler<span className="sr-only"> chambre {choisie.numero}</span>
              </button>
              <button
                type="button"
                aria-pressed={clientPresent(choisie)}
                disabled={!piedActif}
                onClick={() => void basculerClient(choisie)}
                className={`flex min-h-11 items-center gap-1.5 rounded-sm px-2.5 text-sm font-bold whitespace-nowrap disabled:opacity-50 ${
                  clientPresent(choisie)
                    ? 'bg-laiton-clair text-laiton shadow-[inset_0_0_0_2px_var(--color-laiton)]'
                    : 'bg-blanc shadow-[inset_0_0_0_1px_var(--color-encre-3)]'
                }`}
              >
                <Icone nom="client" className="size-5 text-laiton" />
                {clientPresent(choisie) ? 'Client parti' : 'Client présent'}
                <span className="sr-only"> chambre {choisie.numero}</span>
              </button>
            </div>
            <button
              type="button"
              disabled={!piedActif}
              onClick={() => void terminerChambre(choisie)}
              className="flex min-h-20 flex-1 items-center justify-center gap-4 rounded-md bg-encre px-5 py-2.5 text-white transition-transform hover:bg-encre-survol active:scale-[.98] disabled:cursor-not-allowed disabled:bg-encre-3"
            >
              <Icone nom="check" className="size-[34px]" epaisseur={2.8} />
              <span className="text-left">
                <strong className="block text-xl leading-tight font-extrabold">Terminé</strong>
                <small className="block text-sm text-scene-texte">Chambre {choisie.numero}</small>
              </span>
            </button>
          </div>
        </div>
      )}

      {signalee && reglages && (
        <FeuilleSignaler
          menage={signalee}
          motifs={reglages.motifs_signalement}
          deja={mesSignalements(signalee.chambre_id)}
          fuseau={fuseau}
          onFermer={() => setSignaleeId(null)}
          onEnvoye={() => {
            setSignaleeId(null)
            afficher(`Signalement envoyé pour la chambre ${signalee.numero}. La direction le voit.`)
            void recharger()
          }}
        />
      )}
    </>
  )
}
