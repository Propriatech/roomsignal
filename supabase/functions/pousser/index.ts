// Fonction Edge `pousser` : envoie une notification de la cloche vers les téléphones de son
// destinataire (Web Push), pour qu'elle s'affiche même téléphone verrouillé.
//
// Appelée par la BASE seulement : un déclencheur sur la table notifications (migration 0016) poste
//   { notification: <id> }  avec l'en-tête  x-roomsignal-jeton: <jeton gardé dans la base>.
// La fonction représente ce jeton à la base (push_a_envoyer), qui ne rend les téléphones que s'il est
// le bon : un appel venu d'ailleurs ne déclenche donc rien et n'apprend rien.
//
// Réponses : 200 { envoyes, retires, echecs } · 400 { erreur: 'requete' } · 405 · 503 (clés absentes).
// Rien du texte ni des adresses des téléphones n'est écrit dans les journaux.
//
// Secrets à poser (voir INSTALLATION.md) : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
import webpush from 'npm:web-push@3.6.7'
import { endpointPushValide, messagePush, reponse, uuidValide } from '../_shared/outils.ts'
import { admin, ErreurServeur, verifier } from '../_shared/serveur.ts'

const CLE_PUBLIQUE = Deno.env.get('VAPID_PUBLIC_KEY') ?? ''
const CLE_PRIVEE = Deno.env.get('VAPID_PRIVATE_KEY') ?? ''
const SUJET = Deno.env.get('VAPID_SUBJECT') ?? ''

/** Durée pendant laquelle le service garde le message pour un téléphone éteint ou sans réseau : 12 heures. */
const DUREE_DE_VIE_S = 12 * 60 * 60

interface Ligne {
  texte: string
  endpoint: string
  p256dh: string
  auth: string
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reponse(405, { erreur: 'methode' })

  try {
    if (!CLE_PUBLIQUE || !CLE_PRIVEE || !SUJET) return reponse(503, { erreur: 'cles' })

    const jeton = req.headers.get('x-roomsignal-jeton') ?? ''
    const corps = (await req.json().catch(() => null)) as { notification?: unknown } | null
    const id = corps?.notification
    if (jeton.length < 32 || jeton.length > 200 || !uuidValide(id)) {
      return reponse(400, { erreur: 'requete' })
    }

    const lignes = verifier(
      await admin.rpc('push_a_envoyer', { p_notification: id, p_jeton: jeton }),
      'lecture des téléphones',
    ) as Ligne[] | null
    if (!lignes || lignes.length === 0) return reponse(200, { envoyes: 0, retires: 0, echecs: 0 })

    const message = messagePush(id, lignes[0].texte)
    let envoyes = 0
    let retires = 0
    let echecs = 0

    await Promise.all(
      lignes.map(async (l) => {
        // Seconde vérification, côté serveur, de l'adresse du service de notifications.
        if (!endpointPushValide(l.endpoint)) {
          echecs++
          return
        }
        try {
          await webpush.sendNotification({ endpoint: l.endpoint, keys: { p256dh: l.p256dh, auth: l.auth } }, message, {
            TTL: DUREE_DE_VIE_S,
            urgency: 'high',
            timeout: 8000,
            vapidDetails: { subject: SUJET, publicKey: CLE_PUBLIQUE, privateKey: CLE_PRIVEE },
          })
          envoyes++
        } catch (e) {
          const statut = (e as { statusCode?: number }).statusCode
          // 404 ou 410 : ce téléphone n'existe plus pour le service (application retirée, alertes coupées).
          if (statut === 404 || statut === 410) {
            await admin.from('abonnements_push').delete().eq('endpoint', l.endpoint)
            retires++
          } else {
            echecs++
            console.error(`pousser : envoi refusé (statut ${statut ?? 'inconnu'})`)
          }
        }
      }),
    )
    return reponse(200, { envoyes, retires, echecs })
  } catch (e) {
    console.error('pousser :', e instanceof ErreurServeur ? e.message : 'erreur imprévue')
    return reponse(500, { erreur: 'serveur' })
  }
})
