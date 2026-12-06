// Fonction Edge `personnes` : créer une personne, changer son code, la désactiver (session direction),
// et créer le tout premier compte (sans session, seulement quand `personnes` est vide).
// POST { action, … }
//   creer          { prenom, role, code? } → 200 { id, code }
//   changer_code   { id, code? }           → 200 { code }
//   desactiver     { id }                  → 200 {}
//   premier_compte { prenom, code }        → 200 { id }   (sans session, table vide seulement)
//   etat           {}                      → 200 { premier_compte_possible }   (sans session, lecture seule)
// Erreurs : 400 { erreur: 'requete' } · 400 { erreur: 'code_faible' } (code choisi évident) · 403 { erreur: 'interdit' } · 404 { erreur: 'introuvable' }
//           409 { erreur: 'code_pris' } · 409 { erreur: 'soi_meme' } · 500 { erreur: 'serveur' }
import {
  codeEvident,
  codeValide,
  empreinte,
  genererCode,
  lireCorps,
  preflight,
  prenomPropre,
  reponse,
  ROLES,
  type Role,
  uuidValide,
} from '../_shared/outils.ts'
import { admin, creerCompte, ErreurServeur, SECRET, supprimerCompte } from '../_shared/serveur.ts'

// Erreur Postgres « valeur déjà prise » (index unique).
const DOUBLON = '23505'
// Nombre de tirages avant d'abandonner quand le code généré est déjà pris (1 chance sur 10 000 par tirage avec 100 personnes).
const TIRAGES = 20

class Refus extends Error {
  constructor(readonly statut: number, readonly erreur: string) {
    super(erreur)
  }
}

/** Code choisi par la direction : 6 chiffres (sinon 400 requete) et pas une suite évidente (sinon 400 code_faible). */
function verifierCodeChoisi(code: unknown): asserts code is string {
  if (!codeValide(code)) throw new Refus(400, 'requete')
  if (codeEvident(code)) throw new Refus(400, 'code_faible')
}

/** La personne active derrière le jeton, si elle est de la direction ; sinon Refus 403. */
async function direction(req: Request): Promise<{ id: string }> {
  const jeton = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!jeton) throw new Refus(403, 'interdit')
  const { data, error } = await admin.auth.getUser(jeton)
  if (error || !data.user) throw new Refus(403, 'interdit')
  const r = await admin
    .from('personnes')
    .select('id, role')
    .eq('compte_id', data.user.id)
    .eq('active', true)
    .maybeSingle()
  if (r.error) throw new ErreurServeur(`appelant : ${r.error.message}`)
  if (!r.data || r.data.role !== 'direction') throw new Refus(403, 'interdit')
  return { id: r.data.id }
}

/** Personne active par identifiant, sinon Refus 404. */
async function personneActive(id: unknown): Promise<{ id: string; compte_id: string | null }> {
  if (!uuidValide(id)) throw new Refus(400, 'requete')
  const r = await admin.from('personnes').select('id, compte_id').eq('id', id).eq('active', true).maybeSingle()
  if (r.error) throw new ErreurServeur(`personne : ${r.error.message}`)
  if (!r.data) throw new Refus(404, 'introuvable')
  return r.data
}

/**
 * Écrit une empreinte de code avec `ecrire` (insert ou update).
 * Code choisi : un doublon donne 409. Code généré : nouveau tirage en cas de doublon.
 */
async function avecCode<T>(
  choisi: unknown,
  ecrire: (empreinte: string) => Promise<{ data: T | null; error: { code?: string; message: string } | null }>,
): Promise<{ code: string; data: T | null }> {
  if (choisi !== undefined) verifierCodeChoisi(choisi)
  for (let i = 0; i < TIRAGES; i++) {
    const code = choisi === undefined ? genererCode() : (choisi as string)
    const r = await ecrire(await empreinte(code, SECRET))
    if (!r.error) return { code, data: r.data }
    if (r.error.code !== DOUBLON) throw new ErreurServeur(`écriture du code : ${r.error.message}`)
    if (choisi !== undefined) throw new Refus(409, 'code_pris')
  }
  throw new ErreurServeur('aucun code libre trouvé')
}

async function creer(corps: Record<string, unknown>) {
  const prenom = prenomPropre(corps.prenom)
  const role = corps.role as Role
  if (!prenom || !ROLES.includes(role)) throw new Refus(400, 'requete')
  const { code, data } = await avecCode(corps.code, async (e) =>
    await admin.from('personnes').insert({ prenom, role, code_empreinte: e }).select('id').single(),
  )
  const id = (data as unknown as { id: string }).id
  try {
    await creerCompte(id)
  } catch (e) {
    // Pas de personne sans compte : on annule la création.
    await admin.from('personnes').delete().eq('id', id)
    throw e
  }
  return { id, code }
}

async function changerCode(corps: Record<string, unknown>) {
  const personne = await personneActive(corps.id)
  // Une seule écriture : nouvelle empreinte ET compte_id = null. L'ancienne session meurt dans la base
  // avant tout appel à Auth (un doublon s'arrête là, rien d'autre ne bouge).
  const { code } = await avecCode(corps.code, async (e) =>
    await admin
      .from('personnes')
      .update({ code_empreinte: e, compte_id: null })
      .eq('id', personne.id)
      .eq('active', true)
      .select('id')
      .single(),
  )
  // Puis l'ancien compte Auth est supprimé et un neuf créé. Si l'un des deux échoue (500), compte_id reste
  // null : la première connexion avec le nouveau code recrée le compte (et remplace l'orphelin éventuel).
  await supprimerCompte(personne.compte_id)
  await creerCompte(personne.id)
  return { code }
}

async function desactiver(corps: Record<string, unknown>, appelant: { id: string }) {
  const personne = await personneActive(corps.id)
  // Garde-fou : la direction ne se désactive pas elle-même (l'hôtel resterait sans gestionnaire).
  if (personne.id === appelant.id) throw new Refus(409, 'soi_meme')
  // La ligne reste pour l'historique ; l'empreinte devient une valeur qu'aucun HMAC hexadécimal ne peut égaler.
  const r = await admin
    .from('personnes')
    .update({ active: false, compte_id: null, code_empreinte: `desactive-${crypto.randomUUID()}` })
    .eq('id', personne.id)
  if (r.error) throw new ErreurServeur(`désactivation : ${r.error.message}`)
  await supprimerCompte(personne.compte_id)
  return {}
}

async function premierCompte(corps: Record<string, unknown>) {
  const prenom = prenomPropre(corps.prenom)
  if (!prenom) throw new Refus(400, 'requete')
  verifierCodeChoisi(corps.code)
  const r = await admin.rpc('premier_compte', { p_prenom: prenom, p_empreinte: await empreinte(corps.code, SECRET) })
  if (r.error) throw new ErreurServeur(`premier compte : ${r.error.message}`)
  if (!r.data) throw new Refus(403, 'interdit')
  const id = r.data as string
  // En cas d'échec ici, la personne existe sans compte : `connexion` le recrée à la première connexion.
  await creerCompte(id)
  return { id }
}

/** Lecture seule, sans session : dit seulement si `personnes` est vide (écran « premier compte » du site). */
async function etat() {
  const r = await admin.from('personnes').select('id', { head: true, count: 'exact' })
  if (r.error) throw new ErreurServeur(`état : ${r.error.message}`)
  return { premier_compte_possible: r.count === 0 }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return preflight()
  if (req.method !== 'POST') return reponse(405, { erreur: 'methode' })

  try {
    if (!SECRET) throw new ErreurServeur('CODE_SECRET absent')
    const corps = await lireCorps(req)
    if (!corps) return reponse(400, { erreur: 'requete' })

    // Seules actions permises sans session.
    if (corps.action === 'premier_compte') return reponse(200, await premierCompte(corps))
    if (corps.action === 'etat') return reponse(200, await etat())

    const appelant = await direction(req)
    switch (corps.action) {
      case 'creer':
        return reponse(200, await creer(corps))
      case 'changer_code':
        return reponse(200, await changerCode(corps))
      case 'desactiver':
        return reponse(200, await desactiver(corps, appelant))
      default:
        return reponse(400, { erreur: 'requete' })
    }
  } catch (e) {
    if (e instanceof Refus) return reponse(e.statut, { erreur: e.erreur })
    console.error('personnes :', e instanceof Error ? e.message : 'erreur inconnue')
    return reponse(500, { erreur: 'serveur' })
  }
})
