// Outils serveur partagés des fonctions Edge (Deno seulement : client à clé de service, comptes Auth).
// La logique pure, testée par Vitest, reste dans outils.ts.
import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { DOMAINE_COMPTES } from './outils.ts'

export const SECRET = Deno.env.get('CODE_SECRET') ?? ''

/** Client à clé de service (variables fournies par la plateforme Supabase). */
export const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

/** Erreur imprévue : réponse 500, détail dans les journaux seulement. */
export class ErreurServeur extends Error {}

export function verifier<T>(r: { data: T; error: { message: string } | null }, quoi: string): T {
  if (r.error) throw new ErreurServeur(`${quoi} : ${r.error.message}`)
  return r.data
}

export const emailDe = (personneId: string) => `${personneId}${DOMAINE_COMPTES}`

/** Supprime un compte Auth (déjà absent : rien à faire). Ses sessions ne correspondent plus à personne. */
export async function supprimerCompte(compteId: string | null): Promise<void> {
  if (!compteId) return
  const r = await admin.auth.admin.deleteUser(compteId)
  if (r.error && r.error.status !== 404) throw new ErreurServeur(`suppression du compte : ${r.error.message}`)
}

/**
 * Crée un compte Auth NEUF pour la personne et le relie (compte_id), à n'appeler que si compte_id est null.
 * - Un compte orphelin existe déjà avec la même adresse (création ou suppression interrompue) :
 *   il est supprimé puis recréé, jamais relié tel quel, pour qu'aucune de ses anciennes sessions ne revive.
 * - La liaison échoue, ou ne touche aucune ligne (personne désactivée entre-temps, ou déjà reliée par une
 *   réparation parallèle) : le compte tout juste créé est supprimé et l'appel échoue (500).
 */
export async function creerCompte(personneId: string): Promise<void> {
  const email = emailDe(personneId)
  let cree = await admin.auth.admin.createUser({ email, email_confirm: true })
  if (cree.error?.code === 'email_exists') {
    // generateLink renvoie l'utilisateur existant : seul moyen direct de retrouver son id par l'adresse.
    // Le lien produit ici n'est ni renvoyé ni envoyé.
    const existant = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    if (existant.error || existant.data.user?.email !== email) {
      throw new ErreurServeur(`compte orphelin introuvable : ${existant.error?.message}`)
    }
    await supprimerCompte(existant.data.user.id)
    cree = await admin.auth.admin.createUser({ email, email_confirm: true })
  }
  if (cree.error || !cree.data.user) throw new ErreurServeur(`compte : ${cree.error?.message}`)

  // Garde-fous : on ne relie que si la personne est toujours active et sans compte. Une réparation
  // parallèle déjà faite, ou une désactivation survenue entre-temps, ne sont jamais écrasées.
  const lien = await admin
    .from('personnes')
    .update({ compte_id: cree.data.user.id })
    .eq('id', personneId)
    .eq('active', true)
    .is('compte_id', null)
    .select('id')
  if (lien.error || lien.data?.length !== 1) {
    await admin.auth.admin.deleteUser(cree.data.user.id)
    throw new ErreurServeur(`liaison du compte : ${lien.error?.message ?? 'personne inactive ou déjà reliée'}`)
  }
}
