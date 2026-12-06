'use client'
// Onglet « Réglages » de la direction : chambres (liste, ajout en série, type, retrait), types de chambre,
// personnes et leurs codes.
//
// Tout passe par le chemin commun des actions (useExecuter, src/lib/actions-ecran.ts) : une seule action à la fois
// (un double clic n'envoie rien de plus), retour arrière et message en cas d'échec, relecture après réussite.
// Changements « optimistes » (affichés avant la réponse) : seulement le type d'une chambre et son retrait.
// Personnes et codes : on attend toujours le serveur (c'est lui qui crée le code).
import { Bouton } from '@/composants/ui'
import type { Resultat } from '@/lib/actions'
import { useExecuter } from '@/lib/actions-ecran'
import { useSession } from '@/lib/session'
import { useReglages, type ChambreReglages } from './reglages/crochet'
import SectionChambres from './reglages/SectionChambres'
import SectionPersonnes from './reglages/SectionPersonnes'
import SectionSerie from './reglages/SectionSerie'
import SectionTypes from './reglages/SectionTypes'

/**
 * Lance une action par l'exécuteur commun et renvoie sa réponse.
 * null : l'appui a été ignoré (une autre action était en cours).
 */
export type Lancer = <T>(
  id: string,
  champs: Partial<ChambreReglages>,
  appel: () => Promise<Resultat<T>>,
) => Promise<Resultat<T> | null>

export default function Reglages() {
  const reglages = useReglages()
  const { personne } = useSession()
  const { executer, occupe, appliquer } = useExecuter<ChambreReglages>({ recharger: reglages.recharger })

  if (reglages.chargement) {
    // Première lecture en échec : on le dit, avec un bouton, plutôt qu'un « Chargement… » sans fin.
    // (Le crochet réessaie aussi tout seul toutes les 5 s.)
    if (reglages.echec) {
      return (
        <div className="mt-4">
          <h1 className="text-xl leading-tight font-extrabold">Réglages</h1>
          <p role="alert" className="mt-3 text-encre-2">
            Impossible de charger les réglages.
          </p>
          <Bouton variante="second" className="mt-3" onClick={() => void reglages.recharger()}>
            Réessayer
          </Bouton>
        </div>
      )
    }
    return (
      <p role="status" className="mt-4 text-encre-2">
        Chargement…
      </p>
    )
  }

  // L'exécuteur ne renvoie que vrai ou faux : on garde la réponse complète (nombre créé, code…) au passage.
  const lancer: Lancer = async (id, champs, appel) => {
    const recu: { r?: Awaited<ReturnType<typeof appel>> } = {}
    await executer(id, champs, async () => {
      recu.r = await appel()
      return recu.r
    })
    return recu.r ?? null
  }

  // Lecture du serveur + changements optimistes (type changé, chambre retirée).
  const chambres = appliquer(reglages.chambres)
  const actives = chambres.filter((c) => c.active)

  return (
    <div className="mt-4">
      {/* Le seul titre de niveau 1 de la page (la coquille de la direction n'en met pas). */}
      <h1 className="text-xl leading-tight font-extrabold">Réglages</h1>
      <div className="mt-6 grid max-w-[820px] gap-10">
        <SectionChambres chambres={actives} types={reglages.types} occupe={occupe} lancer={lancer} />
        <SectionSerie actives={actives} types={reglages.types} occupe={occupe} lancer={lancer} />
        <SectionTypes chambres={chambres} types={reglages.types} occupe={occupe} lancer={lancer} />
        <SectionPersonnes personnes={reglages.personnes} moi={personne?.id ?? null} occupe={occupe} lancer={lancer} />
      </div>
    </div>
  )
}
