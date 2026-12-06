// Fonction Edge `connexion` : un code à 6 chiffres contre une session Supabase Auth.
// POST { code, appareil } sans session
//   200 { token_hash }                       → le site appelle verifyOtp({ token_hash, type: 'magiclink' })
//   401 { erreur: 'code', essais_restants }  → mauvais code (ou pas 6 chiffres)
//   429 { erreur: 'bloque', jusqua }         → trop d'échecs en 15 minutes : 5 par appareil, 30 par IP, 300 en tout
//   400 { erreur: 'requete' }                → corps illisible, appareil absent ou trop long, ou IP inconnue
import {
  appareilValide,
  codeValide,
  debutFenetre,
  decider,
  empreinte,
  ipDe,
  lireCorps,
  preflight,
  reponse,
  type Tentative,
} from '../_shared/outils.ts'
import { admin, creerCompte, emailDe, ErreurServeur, SECRET, verifier } from '../_shared/serveur.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  if (req.method !== 'POST') return reponse(405, { erreur: 'methode' })

  try {
    if (!SECRET) throw new ErreurServeur('CODE_SECRET absent')
    const corps = await lireCorps(req)
    // La passerelle Supabase pose toujours x-forwarded-for ; sans lui on refuse plutôt que de
    // ranger tout le monde dans un même compteur.
    const ip = ipDe(req.headers.get('x-forwarded-for'))
    if (!corps || !appareilValide(corps.appareil) || !ip) return reponse(400, { erreur: 'requete' })
    const appareil = corps.appareil

    // L'appel est enregistré d'emblée comme un échec ; c'est la BASE qui date la ligne (cree_a default now()),
    // et cette date sert de « maintenant » : une seule horloge pour tous les appels, quelle que soit
    // l'instance qui les sert. La ligne de l'appel est retirée s'il réussit ou s'il est bloqué.
    const [moi] = verifier(
      await admin.from('tentatives_connexion').insert({ appareil, ip }).select('id, cree_a'),
      'enregistrement',
    ) as { id: number; cree_a: string }[]
    const maintenant = new Date(moi.cree_a)
    // Borne basse incluse partout : purge (< debut), lecture (>= debut), decider (>= debut). Pas de borne haute.
    const debut = debutFenetre(maintenant).toISOString()

    // Ménage : les tentatives sorties de la fenêtre disparaissent à chaque appel.
    verifier(await admin.from('tentatives_connexion').delete().lt('cree_a', debut), 'purge')

    const retirer = async () => verifier(await admin.from('tentatives_connexion').delete().eq('id', moi.id), 'retrait')

    // On compte TOUTES les autres lignes de la fenêtre, y compris celles d'appels simultanés encore en cours
    // (même s'ils réussiront ensuite, même datées un peu après nous). Deux appels parallèles se voient donc
    // forcément l'un l'autre, sauf si l'un lit avant que l'autre n'ait écrit : dans ce cas c'est le second
    // qui voit le premier. Une rafale peut bloquer un peu trop tôt, jamais laisser passer un essai de trop.
    // Une seule lecture de toute la fenêtre (au plus ~300 lignes : au-delà, tout est bloqué et les
    // appels bloqués ne sont pas gardés). Les plus récentes d'abord, au cas où la limite de lignes
    // de l'API couperait la liste sous une rafale.
    const tentatives = verifier(
      await admin
        .from('tentatives_connexion')
        .select('appareil, ip, cree_a')
        .gte('cree_a', debut)
        .neq('id', moi.id)
        .order('id', { ascending: false }),
      'lecture',
    ) as Tentative[]

    // Décision AVANT de regarder le code : un appareil bloqué n'apprend rien, même avec le bon code.
    const decision = decider(tentatives, appareil, ip, maintenant)
    if (decision.bloque) {
      await retirer()
      return reponse(429, { erreur: 'bloque', jusqua: decision.jusqua })
    }
    const echec = () => reponse(401, { erreur: 'code', essais_restants: decision.essais_restants })

    // Pas 6 chiffres : échec compté, aucune requête sur `personnes`.
    if (!codeValide(corps.code)) return echec()

    const personne = verifier(
      await admin
        .from('personnes')
        .select('id, compte_id')
        .eq('code_empreinte', await empreinte(corps.code, SECRET))
        .eq('active', true)
        .maybeSingle(),
      'recherche',
    ) as { id: string; compte_id: string | null } | null
    if (!personne) return echec()

    // Réparation : personne active sans compte Auth (création, changement de code ou premier compte
    // interrompus). Un compte neuf est créé et relié ; un éventuel orphelin de même adresse est remplacé.
    // (compte_id ne peut pas viser un compte supprimé : la clé étrangère le remet à null.)
    if (!personne.compte_id) await creerCompte(personne.id)

    const lien = await admin.auth.admin.generateLink({ type: 'magiclink', email: emailDe(personne.id) })
    if (lien.error) throw new ErreurServeur(`lien : ${lien.error.message}`)
    await retirer()
    return reponse(200, { token_hash: lien.data.properties.hashed_token })
  } catch (e) {
    console.error('connexion :', e instanceof Error ? e.message : 'erreur inconnue')
    return reponse(500, { erreur: 'serveur' })
  }
})
