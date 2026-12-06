'use client'
// Écran de connexion. À l'installation (aucune personne en base), il montre à la place
// le formulaire « Premier compte » qui crée la direction.
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import BandeauReseau from '@/composants/BandeauReseau'
import ChampCode from '@/composants/ChampCode'
import { Bouton, Champ } from '@/composants/ui'
import { etatInstallation, MESSAGE_RESEAU, premierCompte } from '@/lib/actions'
import { NOM_APPLICATION } from '@/lib/app'
import { heure } from '@/lib/jour'
import { useReseau } from '@/lib/reseau'
import { ACCUEIL, useAvisSession, useSession, type ResultatConnexion } from '@/lib/session'

type Ecran = 'verification' | 'connexion' | 'premier'

export default function PageConnexion() {
  const { personne, chargement } = useSession()
  const router = useRouter()
  const { signaler } = useReseau()
  const [ecran, setEcran] = useState<Ecran>('verification')
  const [info, setInfo] = useState<string | null>(null)

  // Déjà connecté : direction l'écran de son rôle.
  useEffect(() => {
    if (!chargement && personne) router.replace(ACCUEIL[personne.role])
  }, [chargement, personne, router])

  // Faut-il créer le premier compte ? Demandé au serveur ; en cas d'échec, redemandé toutes les 5 s
  // (et tout de suite au retour du réseau) jusqu'à une réponse, pour que le bandeau ne reste pas affiché.
  useEffect(() => {
    if (chargement || personne) return
    let actif = true
    let minuterie: ReturnType<typeof setTimeout> | undefined
    const verifier = async () => {
      clearTimeout(minuterie)
      const r = await etatInstallation()
      if (!actif) return
      if (r.ok) {
        signaler('installation', true)
        setEcran(r.donnees.premierComptePossible ? 'premier' : 'connexion')
        return
      }
      // Sans réponse : on montre la connexion (cas le plus courant) avec le bandeau « Pas de connexion ».
      if (r.raison === 'reseau') signaler('installation', false)
      setEcran((e) => (e === 'verification' ? 'connexion' : e))
      minuterie = setTimeout(() => void verifier(), 5000)
    }
    void verifier()
    const auRetour = () => void verifier()
    window.addEventListener('online', auRetour)
    return () => {
      actif = false
      clearTimeout(minuterie)
      window.removeEventListener('online', auRetour)
      signaler('installation', true)
    }
  }, [chargement, personne, signaler])

  return (
    <div className="flex min-h-dvh flex-col">
      <BandeauReseau />
      <main className="flex flex-1 items-start justify-center px-4 pt-[12vh] pb-10">
        <div className="w-full max-w-[420px]">
          <p className="text-center text-sm font-bold tracking-wide text-encre-2 uppercase">{NOM_APPLICATION}</p>
          {ecran === 'premier' ? (
            <PremierCompte
              surCompteExistant={(message) => {
                setInfo(message)
                setEcran('connexion')
              }}
            />
          ) : (
            <Connexion info={info} attente={ecran === 'verification' || chargement} />
          )}
        </div>
      </main>
    </div>
  )
}

// ───────── Connexion par code ─────────

/** Heure de fin du blocage, arrondie à la minute suivante (« Réessayez à 10 h 57 »), dans le fuseau de l'appareil. */
function heureDeReprise(jusqua: string): string {
  const minute = 60_000
  const reprise = new Date(Math.ceil((Date.parse(jusqua) + 1) / minute) * minute)
  return heure(reprise.toISOString(), Intl.DateTimeFormat().resolvedOptions().timeZone)
}

function messageDErreur(r: Exclude<ResultatConnexion, 'ok'>): string {
  if (r.erreur === 'code') {
    if (r.essaisRestants === 0) return 'Code incorrect. C’était le dernier essai : attendez 15 minutes.'
    return `Code incorrect. Il reste ${r.essaisRestants} ${r.essaisRestants > 1 ? 'essais' : 'essai'}.`
  }
  if (r.erreur === 'bloque') return `Trop d’essais. Réessayez à ${heureDeReprise(r.jusqua)}.`
  if (r.erreur === 'impossible') return 'Connexion impossible pour le moment. Réessayez.'
  return 'Connexion impossible. Vérifiez le réseau et réessayez.'
}

function Connexion({ info, attente }: { info: string | null; attente: boolean }) {
  const { seConnecter } = useSession()
  const { avis, effacerAvis } = useAvisSession()
  const [code, setCode] = useState('')
  const [erreur, setErreur] = useState<string | null>(null)
  const [envoi, setEnvoi] = useState(false)
  const champ = useRef<HTMLInputElement>(null)
  const zoneErreur = useRef<HTMLParagraphElement>(null)

  const envoyer = useCallback(
    async (valeur: string) => {
      setEnvoi(true)
      setErreur(null)
      const r = await seConnecter(valeur)
      setEnvoi(false)
      if (r === 'ok') {
        effacerAvis()
        return // la page change d'elle-même (personne connue)
      }
      setCode('')
      setErreur(messageDErreur(r))
    },
    [seConnecter, effacerAvis],
  )

  // Après un échec, le focus va sur le message (il est lu), puis le champ reste à un toucher.
  useEffect(() => {
    if (erreur) zoneErreur.current?.focus()
  }, [erreur])

  // Le champ prend le focus dès qu'il est prêt (le clavier numérique s'ouvre sur téléphone).
  useEffect(() => {
    if (!attente) champ.current?.focus()
  }, [attente])

  return (
    <>
      <h1 className="mt-2 text-center text-xl leading-tight font-extrabold tracking-[-0.01em]">Connexion</h1>
      <p className="mt-2 text-center text-encre-2">Entrez le code personnel que la direction vous a donné.</p>

      {(avis || info) && (
        <p className="mt-5 rounded-md bg-laiton-clair px-4 py-3 text-sm font-bold text-laiton">{avis ?? info}</p>
      )}

      <form
        className="mt-6 rounded-lg bg-blanc px-5 py-6 shadow-carte"
        onSubmit={(e) => {
          e.preventDefault()
          if (code.length === 6 && !envoi) void envoyer(code)
        }}
      >
        <ChampCode
          ref={champ}
          libelle="Votre code à 6 chiffres"
          valeur={code}
          desactive={envoi || attente}
          idErreur={erreur ? 'erreur-connexion' : undefined}
          onChange={(v) => {
            setCode(v)
            if (v.length > 0) setErreur(null)
            // Envoi automatique au sixième chiffre.
            if (v.length === 6 && !envoi) void envoyer(v)
          }}
        />
        <div className="mt-4 min-h-6 text-center">
          {/* L'erreur est annoncée par le déplacement du focus (pas de zone live : sinon lue deux fois). */}
          {erreur && (
            <p id="erreur-connexion" ref={zoneErreur} tabIndex={-1} className="font-bold text-rouge">
              {erreur}
            </p>
          )}
          <p aria-live="polite" className="text-encre-2">
            {envoi ? 'Vérification…' : ''}
          </p>
        </div>
        {/* Le bouton sert surtout au clavier et aux lecteurs d'écran : le sixième chiffre envoie déjà. */}
        <Bouton type="submit" className="mt-3 w-full" disabled={code.length !== 6 || envoi || attente}>
          Se connecter
        </Bouton>
      </form>
      <p className="mt-5 text-center text-sm text-encre-2">Code oublié ? Demandez-le à la direction.</p>
    </>
  )
}

// ───────── Premier compte (installation) ─────────

function PremierCompte({ surCompteExistant }: { surCompteExistant(message: string): void }) {
  const { seConnecter } = useSession()
  const [prenom, setPrenom] = useState('')
  const [code, setCode] = useState('')
  const [confirmation, setConfirmation] = useState('')
  // L'erreur et le champ qu'elle concerne (relié par aria-describedby).
  const [erreur, setErreur] = useState<{ texte: string; champ: 'prenom' | 'code' | 'confirmation' | null } | null>(null)
  const [envoi, setEnvoi] = useState(false)
  const zoneErreur = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (erreur) zoneErreur.current?.focus()
  }, [erreur])

  /** Attributs d'accessibilité d'un champ : relié au message d'erreur s'il le concerne. */
  const lien = (champ: 'prenom' | 'code' | 'confirmation') =>
    erreur?.champ === champ ? { 'aria-invalid': true, 'aria-describedby': 'erreur-premier-compte' } : {}

  async function creer(e: React.FormEvent) {
    e.preventDefault()
    if (!prenom.trim()) return setErreur({ texte: 'Indiquez votre prénom.', champ: 'prenom' })
    if (!/^[0-9]{6}$/.test(code)) return setErreur({ texte: 'Le code doit faire exactement 6 chiffres.', champ: 'code' })
    if (code !== confirmation) return setErreur({ texte: 'Les deux codes ne sont pas identiques.', champ: 'confirmation' })

    setEnvoi(true)
    setErreur(null)
    const r = await premierCompte(prenom.trim(), code)
    if (!r.ok) {
      setEnvoi(false)
      if (r.code === 'compte_existant') return surCompteExistant(r.message)
      const champ = r.code === 'code_faible' || r.code === 'code_pris' ? 'code' : null
      return setErreur({ texte: r.raison === 'reseau' ? MESSAGE_RESEAU : r.message, champ })
    }
    // Compte créé : on connecte tout de suite la direction avec le code choisi.
    const connexion = await seConnecter(code)
    setEnvoi(false)
    if (connexion !== 'ok') surCompteExistant('Compte créé. Connectez-vous avec votre code.')
  }

  const chiffres = (v: string) => v.replace(/\D/g, '').slice(0, 6)

  return (
    <>
      <h1 className="mt-2 text-center text-xl leading-tight font-extrabold tracking-[-0.01em]">Premier compte</h1>
      <p className="mt-2 text-center text-encre-2">
        Personne n’est encore inscrit. Créez le compte de la direction et choisissez son code : il servira à se
        connecter.
      </p>
      <form className="mt-6 grid gap-5 rounded-lg bg-blanc px-5 py-6 shadow-carte" onSubmit={creer} noValidate>
        <Champ
          libelle="Prénom"
          autoComplete="given-name"
          maxLength={50}
          value={prenom}
          onChange={(e) => setPrenom(e.target.value)}
          {...lien('prenom')}
        />
        <Champ
          libelle="Code à 6 chiffres"
          aide="Évitez les suites simples comme 123456 ou 000000."
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(chiffres(e.target.value))}
          {...lien('code')}
        />
        <Champ
          libelle="Le même code, une seconde fois"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={confirmation}
          onChange={(e) => setConfirmation(chiffres(e.target.value))}
          {...lien('confirmation')}
        />
        {/* Annoncée par le déplacement du focus (pas de zone live : sinon lue deux fois). */}
        {erreur && (
          <p id="erreur-premier-compte" ref={zoneErreur} tabIndex={-1} className="font-bold text-rouge">
            {erreur.texte}
          </p>
        )}
        <Bouton type="submit" action disabled={envoi}>
          {envoi ? 'Création…' : 'Créer le compte'}
        </Bouton>
      </form>
    </>
  )
}
