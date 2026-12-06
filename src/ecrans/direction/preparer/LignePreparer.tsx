'use client'
// Une chambre dans « Préparer la journée » : étiquette, choix « Départ / Recouche / Rien », personne, note d'état.
import { useRef } from 'react'
import Etiquette, { type EtatEtiquette } from '@/composants/Etiquette'
import Icone from '@/composants/Icone'
import Statut from '@/composants/Statut'
import type { ChoixMenage } from '@/lib/actions'
import { heure } from '@/lib/jour'
import { etatMenage } from '@/lib/etat-menage'
import type { MenageEcran } from '@/lib/ordre'
import { pluriel } from '@/lib/texte'
import type { Employe } from './crochet'
import type { LigneChoix, Modif } from './regles'

/** Une ligne telle que l'écran l'affiche : la préparation, plus le numéro, l'étage et le type de la chambre. */
export interface LigneEcran extends LigneChoix {
  /** `jour|chambre_id` : clé des changements optimistes (unique même si l'on change de jour). */
  id: string
  numero: string
  etage: number | null
  type_chambre: string | null
}

const CHOIX: { valeur: ChoixMenage; libelle: string }[] = [
  { valeur: 'depart', libelle: 'Départ' },
  { valeur: 'recouche', libelle: 'Recouche' },
  { valeur: 'rien', libelle: 'Rien' },
]

/** Id du champ « personne » d'une chambre : l'écran y met le focus quand l'envoi la refuse. */
export const idPersonne = (chambreId: string) => `personne-${chambreId}`
/** Id de la ligne d'une chambre. */
export const idLigne = (chambreId: string) => `prep-${chambreId}`

export interface PropsLignePreparer {
  l: LigneEcran
  /** La ligne du jour chez le personnel (aujourd'hui seulement ; null pour un autre jour ou une chambre sans ménage). */
  menage: MenageEcran | null
  nbSignalements: number
  employes: Employe[]
  prenomDe(id: string): string
  fuseau: string
  /** Faux hors connexion : rien n'est modifiable. */
  actif: boolean
  onModifier(modif: Modif): void
}

export default function LignePreparer({ l, menage, nbSignalements, employes, prenomDe, fuseau, actif, onModifier }: PropsLignePreparer) {
  const groupe = useRef<HTMLDivElement>(null)
  // Une chambre déjà faite aujourd'hui ne change plus (le serveur le refuserait) : ses commandes sont grisées.
  const faite = menage !== null && (menage.statut === 'termine' || menage.statut === 'controle')
  const modifiable = actif && !faite

  const choisir = (choix: ChoixMenage, focaliser = false) => {
    if (focaliser) groupe.current?.querySelector<HTMLElement>(`[data-choix="${choix}"]`)?.focus()
    if (choix !== l.choix) onModifier({ choix })
  }

  // Couleur de l'étiquette : l'état de la chambre chez le personnel, sinon ce qui est prévu.
  const etatEtiquette: EtatEtiquette = menage ? menage.statut : l.choix === 'rien' ? 'libre' : 'afaire'

  // La personne de la ligne n'est plus proposable (désactivée) : on la montre quand même, non choisissable.
  const personneHorsListe = l.personne_id !== null && !employes.some((e) => e.id === l.personne_id)

  return (
    <li
      id={idLigne(l.chambre_id)}
      tabIndex={-1}
      className={`grid grid-cols-[62px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-2 rounded-md px-2.5 py-2 xl:grid-cols-[62px_300px_180px_minmax(0,1fr)] xl:gap-x-3.5 ${
        l.choix === 'rien' ? 'bg-transparent' : 'bg-blanc'
      } ${
        // Ligne en attente : contour laiton (le texte « Pas encore envoyé » dit la même chose).
        l.en_attente ? 'shadow-[inset_0_0_0_2px_var(--color-laiton)]' : 'shadow-[inset_0_0_0_1px_var(--color-trait)]'
      }`}
    >
      <Etiquette numero={l.numero} etat={etatEtiquette} taille="petite" />

      {/* Trois boutons radio : un seul arrêt de tabulation, les flèches changent le choix. */}
      <div
        ref={groupe}
        role="radiogroup"
        aria-label={`Ménage de la chambre ${l.numero}`}
        className="flex gap-0.5 rounded-sm bg-fond p-[3px] shadow-[inset_0_0_0_1px_var(--color-trait)]"
      >
        {CHOIX.map((c, i) => {
          const coche = l.choix === c.valeur
          return (
            <button
              key={c.valeur}
              type="button"
              role="radio"
              data-choix={c.valeur}
              aria-checked={coche}
              tabIndex={coche ? 0 : -1}
              disabled={!modifiable}
              onClick={() => choisir(c.valeur)}
              onKeyDown={(ev) => {
                const pas = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0
                if (pas === 0) return
                ev.preventDefault()
                choisir(CHOIX[(i + pas + CHOIX.length) % CHOIX.length].valeur, true)
              }}
              className={`min-h-11 flex-1 rounded-[6px] px-2 py-1.5 text-center text-sm font-bold disabled:cursor-not-allowed xl:min-h-[38px] ${
                coche ? 'bg-encre text-white disabled:bg-encre-2' : 'text-encre-2 hover:text-encre disabled:hover:text-encre-2'
              }`}
            >
              {c.libelle}
            </button>
          )
        })}
      </div>

      {l.choix === 'rien' ? (
        <span className="col-start-2 text-sm text-encre-2 xl:col-start-auto">Pas de ménage</span>
      ) : (
        <select
          id={idPersonne(l.chambre_id)}
          aria-label={`Personne pour la chambre ${l.numero}`}
          value={l.personne_id ?? ''}
          disabled={!modifiable}
          onChange={(ev) => ev.target.value && onModifier({ personneId: ev.target.value })}
          className="col-start-2 min-h-11 min-w-0 rounded-sm border border-encre-3 bg-blanc px-3 text-md disabled:cursor-not-allowed disabled:opacity-60 xl:col-start-auto"
        >
          {/* « Choisir… » seulement tant que personne n'est choisi : on ne revient pas à « personne ». */}
          {l.personne_id === null && <option value="">Choisir…</option>}
          {personneHorsListe && l.personne_id && (
            <option value={l.personne_id} disabled>
              {prenomDe(l.personne_id)} (plus active)
            </option>
          )}
          {employes.map((e) => (
            <option key={e.id} value={e.id}>
              {e.prenom}
            </option>
          ))}
        </select>
      )}

      {/* Note d'état : type de chambre, puis « Pas encore envoyé » ou l'état de la chambre chez le personnel. */}
      <span className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 xl:col-start-auto">
        {l.type_chambre && (
          <span className="self-start rounded-[6px] bg-fond px-2 py-0.5 text-xs font-bold whitespace-nowrap text-encre-2 shadow-[inset_0_0_0_1px_var(--color-trait)]">
            {l.type_chambre}
          </span>
        )}
        {/* Une chambre faite n'est jamais « en attente » (figerSiFaite) : elle montre son état réel. */}
        {l.en_attente ? (
          <span className="text-sm font-bold text-laiton">Pas encore envoyé</span>
        ) : (
          menage && <EtatMenage m={menage} fuseau={fuseau} />
        )}
        {menage && nbSignalements > 0 && (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-laiton">
            <Icone nom="alerte" className="size-4" />
            {pluriel(nbSignalements, 'signalement', 'signalements')}
          </span>
        )}
        {faite && <span className="w-full text-sm text-encre-2">Déjà faite : elle reste telle quelle.</span>}
      </span>
    </li>
  )
}

/** État d'une chambre chez le personnel aujourd'hui (À faire, Terminée à 10 h 12, Contrôlée + étoiles…), d'après etatMenage (src/lib/etat-menage.ts). */
function EtatMenage({ m, fuseau }: { m: MenageEcran; fuseau: string }) {
  const etat = etatMenage(m)
  if (etat === 'termine') return <Statut etat="termine" heure={m.termine_a ? heure(m.termine_a, fuseau) : ''} />
  if (etat === 'controle') return <Statut etat="controle" note={m.note} />
  if (etat === 'client') return <Statut etat="client" heure={heure(m.client_present_a ?? '', fuseau)} />
  return <Statut etat={etat === 'reprise' ? 'reprise' : 'afaire'} />
}
