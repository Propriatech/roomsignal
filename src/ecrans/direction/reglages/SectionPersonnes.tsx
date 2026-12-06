'use client'
// Section « Personnes et codes » : une ligne par personne active, changement de code (choisi ou généré),
// désactivation (avec confirmation), ajout d'une personne. Rien n'est affiché avant la réponse du serveur :
// c'est lui qui crée la personne et le code.
//
// Le code reçu est rangé TOUT DE SUITE (dans la fonction d'appel, avant la relecture de l'écran) dans
// src/lib/code-en-attente.ts : il survit à un changement d'onglet. Tant qu'il n'est pas noté, aucune autre
// action qui produit un code n'est possible : un second code ne peut pas écraser le premier.
import { useEffect, useState } from 'react'
import Icone from '@/composants/Icone'
import { useToast } from '@/composants/Toast'
import { Bouton } from '@/composants/ui'
import { changerCode, creerPersonne, desactiverPersonne, MESSAGE_CODE_CHANGE_SOI, type Resultat, type Role } from '@/lib/actions'
import { effacerCode, lireCode, marquerVu, poserCode, useCodeEnAttente } from '@/lib/code-en-attente'
import { useSession } from '@/lib/session'
import type { Lancer } from '../Reglages'
import CodeUnique from './CodeUnique'
import HorsLigne from './HorsLigne'
import {
  deuxSaisiesValides,
  libelleRole,
  messagePersonnes,
  messagePropreCode,
  nettoyerPrenom,
  trierPersonnes,
  validerCode,
  validerPrenom,
  type PersonneReglages,
} from './regles'
import { AIDE, CARTE, COMPTE, LISTE, SAISIE, TITRE } from './styles'

interface Props {
  personnes: PersonneReglages[]
  /** id de la personne connectée (sa ligne a « Changer le code » mais pas « Désactiver »). */
  moi: string | null
  occupe: boolean
  lancer: Lancer
}

/** Remplace le message d'un refus par celui de cet écran (code_faible, code_pris, soi_meme). */
async function traduit<T>(appel: Promise<Resultat<T>>): Promise<Resultat<T>> {
  const r = await appel
  return r.ok ? r : { ...r, message: messagePersonnes(r) }
}

const NOTEZ_DABORD = 'Notez d’abord le code affiché ci-dessus.'

/** Ligne ouverte : éditeur de code ou confirmation de désactivation (une seule à la fois). */
type Edition = { id: string; mode: 'code' | 'desactiver' } | null

export default function SectionPersonnes({ personnes, moi, occupe, lancer }: Props) {
  const afficher = useToast()
  const code = useCodeEnAttente()
  const [edition, setEdition] = useState<Edition>(null)
  const [prenom, setPrenom] = useState('')
  const [role, setRole] = useState<Role>('employe')

  const actives = trierPersonnes(personnes.filter((p) => p.active))
  const erreurPrenom = validerPrenom(prenom)
  const erreurPrenomVisible = prenom.trim() !== '' ? erreurPrenom : null
  // Un code attend d'être noté : les actions qui en produisent un autre sont bloquées.
  const codeANoter = code !== null

  // L'encadré ne survit pas à sa personne : vue dans la liste puis disparue (désactivée ailleurs) → oublié.
  // « Vue d'abord » : le code arrive AVANT la relecture, la nouvelle personne n'est donc pas encore dans la liste.
  const presente = code ? actives.some((p) => p.id === code.personneId) : false
  useEffect(() => {
    if (!code) return
    if (presente) marquerVu()
    else if (code.vu) effacerCode()
  }, [code, presente])

  async function ajouter(e: React.FormEvent) {
    e.preventDefault()
    if (erreurPrenom || codeANoter) return
    const propre = nettoyerPrenom(prenom)
    const r = await lancer('personne|ajout', {}, async () => {
      const reponse = await traduit(creerPersonne(propre, role))
      // Rangé dès la réponse du serveur, avant la relecture (qui peut durer) : un changement d'onglet ne le perd pas.
      if (reponse.ok) poserCode({ personneId: reponse.donnees.id, prenom: propre, code: reponse.donnees.code, cas: 'creation' })
      return reponse
    })
    if (r?.ok) setPrenom('')
  }

  return (
    <section aria-labelledby="reglages-personnes">
      <h2 id="reglages-personnes" className={TITRE}>
        Personnes et codes <span className={COMPTE}>{actives.length}</span>
      </h2>
      <p className={AIDE}>
        Chacun se connecte avec son code personnel à 6 chiffres. Après 5 essais ratés, la connexion se bloque 15 minutes.
      </p>
      <HorsLigne />

      {code && <CodeUnique code={code} onNote={effacerCode} />}
      {codeANoter && <p className="mt-2 text-sm font-bold text-laiton">{NOTEZ_DABORD}</p>}

      <ol className="mt-3 grid gap-2">
        {actives.map((p) => (
          <LignePersonne
            key={p.id}
            p={p}
            estMoi={p.id === moi}
            edition={edition?.id === p.id ? edition.mode : null}
            onEditer={(mode) => setEdition(mode ? { id: p.id, mode } : null)}
            occupe={occupe}
            codeANoter={codeANoter}
            lancer={lancer}
            onDesactivee={() => afficher(`Compte de ${p.prenom} désactivé : plus aucune connexion possible.`)}
          />
        ))}
      </ol>

      <form onSubmit={(e) => void ajouter(e)} className="mt-3 flex flex-wrap gap-2">
        <label htmlFor="reglages-prenom" className="sr-only">
          Prénom de la nouvelle personne
        </label>
        <input
          id="reglages-prenom"
          value={prenom}
          onChange={(e) => setPrenom(e.target.value)}
          placeholder="Prénom"
          autoComplete="off"
          aria-invalid={erreurPrenomVisible ? true : undefined}
          aria-describedby={erreurPrenomVisible ? 'reglages-prenom-erreur' : undefined}
          className={`flex-1 basis-40 ${SAISIE}`}
        />
        <label htmlFor="reglages-role" className="sr-only">
          Rôle
        </label>
        <select id="reglages-role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={`basis-40 ${LISTE}`}>
          {(['employe', 'controleuse', 'direction'] as const).map((r) => (
            <option key={r} value={r}>
              {libelleRole(r)}
            </option>
          ))}
        </select>
        <Bouton type="submit" action disabled={erreurPrenom !== null || occupe || codeANoter}>
          <Icone nom="plus" />
          Ajouter la personne
        </Bouton>
        {erreurPrenomVisible && (
          <p id="reglages-prenom-erreur" role="alert" className="basis-full text-sm font-bold text-rouge">
            {erreurPrenomVisible}
          </p>
        )}
        {codeANoter && <p className="basis-full text-sm font-bold text-laiton">{NOTEZ_DABORD}</p>}
      </form>
    </section>
  )
}

interface PropsLigne {
  p: PersonneReglages
  estMoi: boolean
  edition: 'code' | 'desactiver' | null
  onEditer(mode: 'code' | 'desactiver' | null): void
  occupe: boolean
  /** Un code attend d'être noté : pas de nouveau code. */
  codeANoter: boolean
  lancer: Lancer
  onDesactivee(): void
}

function LignePersonne({ p, estMoi, edition, onEditer, occupe, codeANoter, lancer, onDesactivee }: PropsLigne) {
  const { seDeconnecter } = useSession()
  const [saisie, setSaisie] = useState('')
  // Son propre code : la seconde saisie (le code n'est jamais montré, la personne le tape deux fois).
  const [confirmation, setConfirmation] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const idCode = `code-${p.id}`

  const fermer = () => {
    setSaisie('')
    setConfirmation('')
    setErreur(null)
    onEditer(null)
  }

  /**
   * Son propre code. Pourquoi pas un code généré et montré une fois : dès la réponse du serveur, la session de cet
   * appareil ne vaut plus rien, et une déconnexion automatique (jeton renouvelé, retour du réseau, rechargement)
   * pourrait effacer le code avant qu'il soit lu — et bloquer une direction seule. Tapé deux fois, il est connu
   * d'avance : rien à montrer, on se déconnecte tout de suite.
   */
  async function envoyerPropreCode() {
    if (codeANoter) return // la déconnexion effacerait le code d'une autre personne encore à noter
    const e = deuxSaisiesValides(saisie, confirmation)
    setErreur(e)
    if (e) return
    await lancer(`personne|${p.id}`, {}, async () => {
      const r = await changerCode(p.id, saisie)
      // Réussite : déconnexion locale immédiate, avec un message neutre sur l'écran de connexion. Attendue (await) :
      // la relecture qui suit l'action ne doit pas passer avant et remplacer cet avis.
      if (r.ok) await seDeconnecter(MESSAGE_CODE_CHANGE_SOI)
      return r.ok ? r : { ...r, message: messagePropreCode(r) }
    })
  }

  /** `choisi` absent : le serveur tire un code au hasard (« Générer un code »). */
  async function envoyerCode(choisi?: string) {
    if (codeANoter) return
    if (choisi !== undefined) {
      const e = validerCode(choisi)
      setErreur(e)
      if (e) return
    }
    await lancer(`personne|${p.id}`, {}, async () => {
      const r = await traduit(changerCode(p.id, choisi))
      if (r.ok) {
        // Rangé dès la réponse, avant la relecture (voir SectionPersonnes).
        poserCode({ personneId: p.id, prenom: p.prenom, code: r.donnees.code, cas: 'changement' })
        fermer()
      }
      return r
    })
  }

  async function desactiver() {
    const r = await lancer(`personne|${p.id}`, {}, async () => {
      const reponse = await traduit(desactiverPersonne(p.id))
      // Le code de cette personne, s'il attendait d'être noté, ne sert plus à rien.
      if (reponse.ok && lireCode()?.personneId === p.id) effacerCode()
      return reponse
    })
    if (r?.ok) onDesactivee()
    else onEditer(null)
  }

  return (
    <li className={`flex flex-wrap items-center gap-x-3.5 gap-y-2 px-3.5 py-3 ${CARTE}`}>
      <div className="min-w-[140px] flex-1">
        <strong className="block">
          {p.prenom}
          {estMoi && <span className="font-normal text-encre-2"> (vous)</span>}
        </strong>
        <span className="text-sm text-encre-2">
          {libelleRole(p.role)} · code <span aria-hidden="true">••••••</span>
          <span className="sr-only">masqué</span>
        </span>
      </div>

      {edition === 'code' && estMoi && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void envoyerPropreCode()
          }}
          className="flex basis-full flex-wrap items-end gap-2"
        >
          <p className="basis-full text-sm font-bold text-laiton">
            Après ce changement, cet appareil sera déconnecté. Vous vous reconnecterez avec ce nouveau code.
          </p>
          {[
            { id: idCode, libelle: 'Nouveau code', valeur: saisie, changer: setSaisie },
            { id: `${idCode}-bis`, libelle: 'Le même code, une seconde fois', valeur: confirmation, changer: setConfirmation },
          ].map((c, i) => (
            <div key={c.id} className="grid gap-1">
              <label htmlFor={c.id} className="text-sm font-bold">
                {c.libelle}
              </label>
              <input
                id={c.id}
                autoFocus={i === 0}
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoComplete="new-password"
                value={c.valeur}
                onChange={(e) => {
                  c.changer(e.target.value.replace(/\D/g, '').slice(0, 6))
                  setErreur(null)
                }}
                aria-invalid={erreur ? true : undefined}
                aria-describedby={erreur ? `${idCode}-erreur` : undefined}
                className={`w-[140px] tracking-[0.2em] ${SAISIE}`}
              />
            </div>
          ))}
          <Bouton type="submit" action disabled={occupe || codeANoter}>
            Enregistrer
          </Bouton>
          <Bouton variante="lien" onClick={fermer} className="min-w-11">
            Annuler
          </Bouton>
          {erreur && (
            <p id={`${idCode}-erreur`} role="alert" className="basis-full text-sm font-bold text-rouge">
              {erreur}
            </p>
          )}
        </form>
      )}

      {edition === 'code' && !estMoi && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void envoyerCode(saisie)
          }}
          className="flex basis-full flex-wrap items-center gap-2 sm:basis-auto"
        >
          <label htmlFor={idCode} className="sr-only">
            Nouveau code de {p.prenom}
          </label>
          <input
            id={idCode}
            autoFocus
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            autoComplete="off"
            placeholder="000000"
            value={saisie}
            onChange={(e) => {
              setSaisie(e.target.value.replace(/\D/g, '').slice(0, 6))
              setErreur(null)
            }}
            aria-invalid={erreur ? true : undefined}
            aria-describedby={erreur ? `${idCode}-erreur` : undefined}
            className={`w-[140px] tracking-[0.2em] ${SAISIE}`}
          />
          <Bouton type="submit" action disabled={occupe || codeANoter}>
            Enregistrer
          </Bouton>
          <Bouton variante="second" action disabled={occupe || codeANoter} onClick={() => void envoyerCode()}>
            Générer un code
          </Bouton>
          <Bouton variante="lien" onClick={fermer} className="min-w-11">
            Annuler
          </Bouton>
          {erreur && (
            <p id={`${idCode}-erreur`} role="alert" className="basis-full text-sm font-bold text-rouge">
              {erreur}
            </p>
          )}
        </form>
      )}

      {edition === 'desactiver' && (
        <div className="flex basis-full flex-wrap items-center gap-2">
          <p role="alert" className="min-w-0 flex-1 basis-full text-sm font-bold md:basis-auto">
            Désactiver {p.prenom} ? Elle sera déconnectée et ne pourra plus se connecter. Ses chambres déjà préparées devront
            être réattribuées.
          </p>
          <Bouton variante="second" autoFocus onClick={() => onEditer(null)}>
            Garder
          </Bouton>
          <Bouton action disabled={occupe} onClick={() => void desactiver()}>
            Oui, désactiver
          </Bouton>
        </div>
      )}

      {edition === null && (
        <div className="flex flex-wrap gap-2">
          <Bouton
            variante="second"
            action
            disabled={occupe || codeANoter}
            onClick={() => {
              setSaisie('') // l'éditeur s'ouvre toujours vide
              setConfirmation('')
              setErreur(null)
              onEditer('code')
            }}
          >
            Changer le code
          </Bouton>
          {/* Pas de « Désactiver » sur sa propre ligne (le serveur refuserait : soi_meme). */}
          {!estMoi && (
            <Bouton variante="lien" action disabled={occupe} onClick={() => onEditer('desactiver')} className="text-rouge">
              Désactiver
            </Bouton>
          )}
        </div>
      )}
    </li>
  )
}
