// Réglages des chambres et des types (direction seulement) : creer_chambres, modifier_chambre,
// retirer_chambre, ajouter_type, supprimer_type. On vérifie le code d'erreur, le message affiché par
// l'écran Réglages, et l'état final lu par la clé de service (rien de créé à moitié).
import { beforeEach, expect, test } from 'vitest'
import { decaler } from '../../src/lib/jour'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu } from '../outils'

let jeu: Jeu
beforeEach(async () => {
  jeu = await remettreAZero()
})

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ligne = Record<string, any>

/** Appel d'une fonction de la base : résultat, code et message d'erreur (undefined si succès). */
async function appel(
  c: Client,
  fonction: string,
  args: Record<string, unknown>,
): Promise<{ data: unknown; code?: string; message?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  return { data: r.data, code: r.error?.code, message: r.error?.message }
}

async function ok(c: Client, fonction: string, args: Record<string, unknown>): Promise<unknown> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  if (r.error) throw new Error(`${fonction} : ${JSON.stringify(r.error)}`)
  return r.data
}

/** Toutes les chambres, triées par numéro (clé de service). */
async function chambres(): Promise<Ligne[]> {
  const r = await admin.from('chambres').select('*').order('numero')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data
}

async function chambre(numero: string): Promise<Ligne[]> {
  const r = await admin.from('chambres').select('*').eq('numero', numero)
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data
}

/** Instantané de tout ce que les réglages peuvent toucher (clé de service). */
async function etat() {
  const [c, t, m, p] = await Promise.all([
    admin.from('chambres').select('*').order('id'),
    admin.from('types_chambre').select('*').order('id'),
    admin.from('menages').select('*').order('id'),
    admin.from('preparation').select('*').order('jour').order('chambre_id'),
  ])
  return { chambres: c.data, types: t.data, menages: m.data, preparation: p.data }
}

test('creer_chambres(6, 501, 5, Double) : renvoie 6, numéros 501 à 506, étage 5', async () => {
  const direction = await en('Direction')
  expect(await ok(direction, 'creer_chambres', { p_nombre: 6, p_premier: 501, p_etage: 5, p_type: jeu.types.Double })).toBe(6)
  const nouvelles = (await chambres()).filter((c) => c.numero.startsWith('50'))
  expect(nouvelles.map((c) => c.numero)).toEqual(['501', '502', '503', '504', '505', '506'])
  for (const c of nouvelles) {
    expect(c.etage).toBe(5)
    expect(c.type_id).toBe(jeu.types.Double)
    expect(c.active).toBe(true)
  }
})

test('creer_chambres(3, 102, null, Double) quand 102 et 103 existent : renvoie 1, seule la 104 est créée, étage null', async () => {
  const avant = await chambres()
  const direction = await en('Direction')
  expect(await ok(direction, 'creer_chambres', { p_nombre: 3, p_premier: 102, p_etage: null, p_type: jeu.types.Double })).toBe(1)
  const apres = await chambres()
  expect(apres).toHaveLength(avant.length + 1)
  const c104 = apres.find((c) => c.numero === '104')!
  expect(c104.etage).toBeNull()
  expect(c104.type_id).toBe(jeu.types.Double)
  expect(c104.active).toBe(true)
  // 102 et 103 n'ont pas bougé.
  expect(apres.filter((c) => c.numero !== '104')).toEqual(avant)
})

test('creer_chambres : 0, 201 ou 500 chambres, premier ≤ 0, dernier > 9999, étage ou type faux : refusés, rien créé', async () => {
  const direction = await en('Direction')
  const avant = await etat()
  const base = { p_nombre: 3, p_premier: 701, p_etage: 7, p_type: jeu.types.Double }
  const cas: [Record<string, unknown>, string][] = [
    [{ p_nombre: 0 }, 'Entre 1 et 200 chambres à la fois.'],
    [{ p_nombre: 201 }, 'Entre 1 et 200 chambres à la fois.'],
    [{ p_nombre: 500 }, 'Entre 1 et 200 chambres à la fois.'],
    [{ p_nombre: null }, 'Entre 1 et 200 chambres à la fois.'],
    [{ p_premier: 0 }, 'Le premier numéro doit être au moins 1.'],
    [{ p_premier: -5 }, 'Le premier numéro doit être au moins 1.'],
    [{ p_premier: 9998 }, 'Le dernier numéro ne peut pas dépasser 9999.'],
    [{ p_premier: 2147483647 }, 'Le dernier numéro ne peut pas dépasser 9999.'],
    [{ p_etage: 201 }, 'L’étage va de -5 à 200.'],
    [{ p_etage: -6 }, 'L’étage va de -5 à 200.'],
    [{ p_type: crypto.randomUUID() }, 'Type de chambre inconnu.'],
    [{ p_type: null }, 'Type de chambre inconnu.'],
  ]
  for (const [changement, message] of cas) {
    const r = await appel(direction, 'creer_chambres', { ...base, ...changement })
    expect(r.code, JSON.stringify(changement)).toBe('P0001')
    expect(r.message, JSON.stringify(changement)).toBe(message)
  }
  // Bornes acceptées : 200 chambres d'un coup, jusqu'au numéro 9999, étage -5.
  expect(await ok(direction, 'creer_chambres', { p_nombre: 200, p_premier: 9800, p_etage: -5, p_type: jeu.types.Simple })).toBe(200)
  const apres = await etat()
  expect(apres.chambres).toHaveLength(avant.chambres!.length + 200)
  expect(apres.types).toEqual(avant.types)
})

test('une chambre créée n’a aucun ménage aujourd’hui', async () => {
  const direction = await en('Direction')
  await ok(direction, 'creer_chambres', { p_nombre: 1, p_premier: 301, p_etage: 3, p_type: jeu.types.Suite })
  const [c301] = await chambre('301')
  const r = await admin.from('menages').select('id').eq('chambre_id', c301.id).eq('jour', jeu.jour)
  expect(r.error).toBeNull()
  expect(r.data).toEqual([])
})

test('modifier_chambre change le type ; type inconnu, chambre inconnue ou retirée : refusé', async () => {
  const direction = await en('Direction')
  await ok(direction, 'modifier_chambre', { p_chambre: jeu.chambres['101'], p_type: jeu.types.Suite })
  const [c101] = await chambre('101')
  expect(c101.type_id).toBe(jeu.types.Suite)
  expect(c101.etage).toBe(1)

  await admin.from('chambres').update({ active: false }).eq('id', jeu.chambres['202'])
  const avant = await etat()
  let r = await appel(direction, 'modifier_chambre', { p_chambre: jeu.chambres['101'], p_type: crypto.randomUUID() })
  expect([r.code, r.message]).toEqual(['P0001', 'Type de chambre inconnu.'])
  r = await appel(direction, 'modifier_chambre', { p_chambre: crypto.randomUUID(), p_type: jeu.types.Double })
  expect([r.code, r.message]).toEqual(['P0001', 'Chambre introuvable.'])
  r = await appel(direction, 'modifier_chambre', { p_chambre: jeu.chambres['202'], p_type: jeu.types.Double })
  expect([r.code, r.message]).toEqual(['P0001', 'Cette chambre est retirée.'])
  expect(await etat()).toEqual(avant)
})

test('retirer_chambre : active = false ; ménage à faire du jour et préparations à venir effacés ; refusé si terminée ou contrôlée aujourd’hui', async () => {
  const hier = decaler(jeu.jour, -1)
  const demain = decaler(jeu.jour, 1)
  // Historique d'hier sur la 102 (doit rester), préparations hier / aujourd'hui / demain.
  const h = await admin
    .from('menages')
    .insert({
      jour: hier, chambre_id: jeu.chambres['102'], type: 'depart', personne_id: jeu.personnes.Ana, priorite: 1,
      statut: 'controle', termine_a: new Date().toISOString(), controle_a: new Date().toISOString(), note: 3,
    })
    .select('id')
    .single()
  expect(h.error).toBeNull()
  const p = await admin.from('preparation').insert([
    { jour: hier, chambre_id: jeu.chambres['102'], choix: 'depart', personne_id: jeu.personnes.Ana },
    { jour: jeu.jour, chambre_id: jeu.chambres['102'], choix: 'recouche', personne_id: jeu.personnes.Ana },
    { jour: demain, chambre_id: jeu.chambres['102'], choix: 'depart', personne_id: jeu.personnes.Marta },
    { jour: demain, chambre_id: jeu.chambres['103'], choix: 'depart', personne_id: jeu.personnes.Marta },
  ])
  expect(p.error).toBeNull()

  const direction = await en('Direction')
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['102'] })
  const [c102] = await chambre('102')
  expect(c102.active).toBe(false)
  const m = await admin.from('menages').select('id, jour').eq('chambre_id', jeu.chambres['102'])
  expect(m.data).toEqual([{ id: h.data!.id, jour: hier }])
  const prep = await admin.from('preparation').select('jour, chambre_id').order('jour')
  expect(prep.data).toEqual([
    { jour: hier, chambre_id: jeu.chambres['102'] },
    { jour: demain, chambre_id: jeu.chambres['103'] },
  ])
  // Le ménage d'Ana sur la 101 n'est pas touché.
  expect((await admin.from('menages').select('id').eq('id', jeu.menages['101'])).data).toHaveLength(1)

  // Chambre sans ménage : retirée ; la retirer une seconde fois ne change rien.
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['202'] })
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['202'] })
  expect((await chambre('202'))[0].active).toBe(false)

  // Terminée (101) ou contrôlée (201) aujourd'hui : refusé, rien ne change.
  await admin.from('menages').update({ statut: 'termine', termine_a: new Date().toISOString() }).eq('id', jeu.menages['101'])
  await admin
    .from('menages')
    .update({ statut: 'controle', termine_a: new Date().toISOString(), controle_a: new Date().toISOString(), note: 2 })
    .eq('id', jeu.menages['201'])
  const avant = await etat()
  for (const numero of ['101', '201'] as const) {
    const r = await appel(direction, 'retirer_chambre', { p_chambre: jeu.chambres[numero] })
    expect([r.code, r.message], numero).toEqual(['P0001', 'Cette chambre a déjà été faite aujourd’hui : retirez-la demain.'])
  }
  const r = await appel(direction, 'retirer_chambre', { p_chambre: crypto.randomUUID() })
  expect([r.code, r.message]).toEqual(['P0001', 'Chambre introuvable.'])
  expect(await etat()).toEqual(avant)
})

test('chambre retirée puis recréée avec le même numéro : réactivée, pas de doublon', async () => {
  const direction = await en('Direction')
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['103'] })
  expect(await ok(direction, 'creer_chambres', { p_nombre: 2, p_premier: 103, p_etage: 4, p_type: jeu.types.Suite })).toBe(2)
  const lignes = await chambre('103')
  expect(lignes).toHaveLength(1)
  expect(lignes[0]).toMatchObject({ id: jeu.chambres['103'], active: true, etage: 4, type_id: jeu.types.Suite })
  expect((await chambre('104'))[0]).toMatchObject({ active: true, etage: 4, type_id: jeu.types.Suite })
})

test('réactivation sans étage donné : la chambre garde son étage ; une nouvelle reste sans étage', async () => {
  const direction = await en('Direction')
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['103'] })
  const avant = (await chambre('103'))[0].etage
  expect(avant).not.toBeNull()
  expect(await ok(direction, 'creer_chambres', { p_nombre: 2, p_premier: 103, p_etage: null, p_type: jeu.types.Suite })).toBe(2)
  expect((await chambre('103'))[0]).toMatchObject({ id: jeu.chambres['103'], active: true, etage: avant, type_id: jeu.types.Suite })
  expect((await chambre('104'))[0]).toMatchObject({ active: true, etage: null, type_id: jeu.types.Suite })
})

test('ajouter_type : nom nettoyé ; vide, trop long ou en double sans tenir compte des majuscules : refusé', async () => {
  const direction = await en('Direction')
  const id = await ok(direction, 'ajouter_type', { p_nom: '  Studio  ' })
  const t = await admin.from('types_chambre').select('id, nom').eq('id', id as string).single()
  expect(t.data).toEqual({ id, nom: 'Studio' })
  // 40 caractères : accepté.
  await ok(direction, 'ajouter_type', { p_nom: 'x'.repeat(40) })

  const avant = await etat()
  const cas: [unknown, string][] = [
    ['', 'Donnez un nom au type.'],
    ['   ', 'Donnez un nom au type.'],
    [null, 'Donnez un nom au type.'],
    ['y'.repeat(41), 'Le nom du type fait 40 caractères au plus.'],
    ['double', 'Ce type existe déjà.'],
    [' DOUBLE ', 'Ce type existe déjà.'],
    ['studio', 'Ce type existe déjà.'],
  ]
  for (const [nom, message] of cas) {
    const r = await appel(direction, 'ajouter_type', { p_nom: nom })
    expect([r.code, r.message], String(nom)).toEqual(['P0001', message])
  }
  expect(await etat()).toEqual(avant)
})

test('supprimer_type : utilisé par une chambre active ou retirée, ou inconnu : refusé ; inutilisé : supprimé', async () => {
  const direction = await en('Direction')
  const studio = (await ok(direction, 'ajouter_type', { p_nom: 'Studio' })) as string
  await ok(direction, 'supprimer_type', { p_type: studio })
  expect((await admin.from('types_chambre').select('id').eq('id', studio)).data).toEqual([])

  // Suite n'est utilisé que par la 202 : active, puis retirée.
  let r = await appel(direction, 'supprimer_type', { p_type: jeu.types.Suite })
  expect([r.code, r.message]).toEqual(['P0001', 'Ce type est utilisé par des chambres : changez-les d’abord.'])
  await ok(direction, 'retirer_chambre', { p_chambre: jeu.chambres['202'] })
  const avant = await etat()
  r = await appel(direction, 'supprimer_type', { p_type: jeu.types.Suite })
  expect([r.code, r.message]).toEqual(['P0001', 'Ce type reste attaché à des chambres retirées : il ne peut pas être supprimé.'])
  r = await appel(direction, 'supprimer_type', { p_type: crypto.randomUUID() })
  expect([r.code, r.message]).toEqual(['P0001', 'Type de chambre inconnu.'])
  expect(await etat()).toEqual(avant)
})

/** Les 5 fonctions, chacune avec des arguments qui réussiraient pour la direction. */
async function lesCinqFonctions(): Promise<[string, Record<string, unknown>][]> {
  const t = await admin.from('types_chambre').insert({ nom: 'Inutilisé' }).select('id').single()
  if (t.error) throw new Error(JSON.stringify(t.error))
  return [
    ['creer_chambres', { p_nombre: 2, p_premier: 301, p_etage: 3, p_type: jeu.types.Double }],
    ['modifier_chambre', { p_chambre: jeu.chambres['101'], p_type: jeu.types.Suite }],
    ['retirer_chambre', { p_chambre: jeu.chambres['103'] }],
    ['ajouter_type', { p_nom: 'Loft' }],
    ['supprimer_type', { p_type: t.data.id }],
  ]
}

test('les 5 fonctions appelées par Ana ou Sofia : 42501, rien ne change', async () => {
  const fonctions = await lesCinqFonctions()
  const [ana, sofia] = await Promise.all([en('Ana'), en('Sofia')])
  const avant = await etat()
  for (const [qui, c] of [['Ana', ana], ['Sofia', sofia]] as const) {
    for (const [fonction, args] of fonctions) {
      expect((await appel(c, fonction, args)).code, `${qui} ${fonction}`).toBe('42501')
    }
  }
  expect(await etat()).toEqual(avant)
})

test('sans session (anon) : les 5 fonctions refusées, rien ne change', async () => {
  const fonctions = await lesCinqFonctions()
  const avant = await etat()
  const anon = anonyme()
  for (const [fonction, args] of fonctions) {
    expect((await appel(anon, fonction, args)).code, fonction).toBe('42501')
  }
  expect(await etat()).toEqual(avant)
})

test('direction désactivée, session encore valide : les 5 fonctions refusées en 42501, rien ne change', async () => {
  const fonctions = await lesCinqFonctions()
  const direction = await en('Direction')
  const r = await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Direction)
  expect(r.error).toBeNull()
  const avant = await etat()
  for (const [fonction, args] of fonctions) {
    expect((await appel(direction, fonction, args)).code, fonction).toBe('42501')
  }
  expect(await etat()).toEqual(avant)
})
