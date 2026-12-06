// Notifications de la cloche : mes_notifications() et marquer_lues().
// La cloche ne montre que ce qui est ADRESSÉ à la personne connectée (prive.notification_pour_moi) :
//   employé : pour_personne = elle ;
//   contrôleuse : pour_role = controleuse, ou pour_personne = elle ;
//   direction : pour_role = direction, pour_personne = elle, ou aucun destinataire.
// (La table reste lisible en entier par la direction, voir lecture.test.ts : la cloche, elle, filtre.)
import { beforeEach, describe, expect, test } from 'vitest'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu, type Prenom } from '../outils'

let jeu: Jeu
type Cle = 'ana' | 'marta' | 'sofia' | 'direction' | 'roleControleuse' | 'roleDirection' | 'personne'
let n: Record<Cle, string>

interface LigneCloche {
  id: string
  cree_a: string
  texte: string
  chambre_id: string | null
  lue: boolean
}

beforeEach(async () => {
  jeu = await remettreAZero()
  // Créées une à une, de la plus ancienne à la plus récente (ordre vérifié plus bas).
  const lignes: [Cle, Record<string, unknown>][] = [
    ['ana', { texte: 'Pour Ana', pour_personne: jeu.personnes.Ana, chambre_id: jeu.chambres['101'] }],
    ['marta', { texte: 'Pour Marta', pour_personne: jeu.personnes.Marta }],
    ['sofia', { texte: 'Pour Sofia', pour_personne: jeu.personnes.Sofia }],
    ['direction', { texte: 'Pour la direction (personne)', pour_personne: jeu.personnes.Direction }],
    ['roleControleuse', { texte: 'Pour la contrôleuse', pour_role: 'controleuse' }],
    ['roleDirection', { texte: 'Pour la direction', pour_role: 'direction' }],
    ['personne', { texte: 'Sans destinataire' }],
  ]
  const debut = Date.now() - 60_000
  const r = await admin
    .from('notifications')
    .insert(lignes.map(([, l], i) => ({ ...l, cree_a: new Date(debut + i * 1000).toISOString() })) as never)
    .select('id, texte')
  if (r.error) throw new Error(JSON.stringify(r.error))
  const parTexte = new Map(r.data.map((x) => [x.texte, x.id]))
  n = Object.fromEntries(lignes.map(([cle, l]) => [cle, parTexte.get(l.texte as string)!])) as Record<Cle, string>
})

/** Appel d'une fonction de la base : données et code d'erreur (undefined si succès). */
async function appel(c: Client, fonction: string, args: Record<string, unknown> = {}): Promise<{ data: unknown; code?: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  return { data: r.data, code: r.error?.code }
}

async function ok<T = unknown>(c: Client, fonction: string, args: Record<string, unknown> = {}): Promise<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = await (c.rpc as any)(fonction, args)
  if (r.error) throw new Error(`${fonction} : ${JSON.stringify(r.error)}`)
  return r.data as T
}

const cloche = async (prenom: Prenom, args: Record<string, unknown> = {}) =>
  ok<LigneCloche[]>(await en(prenom), 'mes_notifications', args)

const ids = (l: { id: string }[]) => l.map((x) => x.id).sort()

/** Toutes les marques de lecture (clé de service), triées. */
async function lues(): Promise<string[]> {
  const r = await admin.from('notifications_lues').select('notification_id, personne_id')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data.map((l) => `${l.notification_id}:${l.personne_id}`).sort()
}

describe('mes_notifications : ce qui est adressé à soi', () => {
  test('Ana : seulement les siennes', async () => {
    const l = await cloche('Ana')
    expect(ids(l)).toEqual([n.ana])
    expect(l[0]).toMatchObject({ texte: 'Pour Ana', chambre_id: jeu.chambres['101'], lue: false })
    expect(Object.keys(l[0]).sort()).toEqual(['chambre_id', 'cree_a', 'id', 'lue', 'texte'])
  })

  test('Marta : seulement les siennes (jamais celles d’Ana)', async () => {
    expect(ids(await cloche('Marta'))).toEqual([n.marta])
  })

  test('Sofia : rôle contrôleuse et les siennes', async () => {
    expect(ids(await cloche('Sofia'))).toEqual([n.roleControleuse, n.sofia].sort())
  })

  test('Direction : rôle direction, les siennes, sans destinataire ; ni celles des autres ni celles de la contrôleuse', async () => {
    const l = await cloche('Direction')
    expect(ids(l)).toEqual([n.direction, n.roleDirection, n.personne].sort())
    // De la plus récente à la plus ancienne.
    expect(l.map((x) => x.id)).toEqual([n.personne, n.roleDirection, n.direction])
  })

  test('fenêtre : aujourd’hui et hier (fuseau de l’hôtel) ; limite ; plus anciennes absentes', async () => {
    const r = await admin
      .from('notifications')
      .insert([
        // Hier à midi, heure de l'hôtel (Europe/Zurich, toujours entre +01 et +02 : 10 h UTC tombe hier).
        { texte: 'Hier', pour_personne: jeu.personnes.Ana, cree_a: new Date(`${decalerJour(jeu.jour, -1)}T10:00:00Z`).toISOString() },
        { texte: 'Avant-hier', pour_personne: jeu.personnes.Ana, cree_a: new Date(`${decalerJour(jeu.jour, -2)}T10:00:00Z`).toISOString() },
      ])
      .select('id, texte')
    if (r.error) throw new Error(JSON.stringify(r.error))
    const textes = (await cloche('Ana')).map((x) => x.texte)
    expect(textes).toEqual(['Pour Ana', 'Hier'])
    expect((await cloche('Ana', { p_limite: 1 })).map((x) => x.texte)).toEqual(['Pour Ana'])
  })
})

/** Jour AAAA-MM-JJ décalé de d jours (calcul en UTC, sans fuseau). */
function decalerJour(jour: string, d: number): string {
  const t = new Date(`${jour}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + d)
  return t.toISOString().slice(0, 10)
}

describe('marquer_lues', () => {
  test('ne marque que ce qui est adressé à soi, renvoie le nombre, idempotent, ne touche pas aux autres', async () => {
    // Marta a déjà lu la sienne.
    const pre = await admin.from('notifications_lues').insert({ notification_id: n.marta, personne_id: jeu.personnes.Marta })
    expect(pre.error).toBeNull()

    const direction = await en('Direction')
    expect(await ok(direction, 'marquer_lues')).toBe(3)
    expect(await lues()).toEqual(
      [
        `${n.marta}:${jeu.personnes.Marta}`,
        `${n.direction}:${jeu.personnes.Direction}`,
        `${n.roleDirection}:${jeu.personnes.Direction}`,
        `${n.personne}:${jeu.personnes.Direction}`,
      ].sort(),
    )
    expect((await cloche('Direction')).every((x) => x.lue)).toBe(true)
    // Deuxième appel : rien de plus.
    expect(await ok(direction, 'marquer_lues')).toBe(0)

    // La contrôleuse n'est pas touchée par la lecture de la direction.
    expect((await cloche('Sofia')).map((x) => x.lue)).toEqual([false, false])
    expect(await ok(await en('Sofia'), 'marquer_lues')).toBe(2)
    expect(await ok(await en('Ana'), 'marquer_lues')).toBe(1)
    // Marta : déjà lue, rien à marquer.
    expect(await ok(await en('Marta'), 'marquer_lues')).toBe(0)
    expect(await lues()).toHaveLength(7)
  })

  test('p_jusqu_a : une notification créée après l’heure donnée reste non lue', async () => {
    const vue = await cloche('Direction')
    const jusquA = vue[0].cree_a // la plus récente affichée
    const r = await admin
      .from('notifications')
      .insert({ texte: 'Arrivée après', pour_role: 'direction', cree_a: new Date(Date.now() + 1000).toISOString() })
      .select('id')
      .single()
    if (r.error) throw new Error(JSON.stringify(r.error))
    const direction = await en('Direction')
    expect(await ok(direction, 'marquer_lues', { p_jusqu_a: jusquA })).toBe(3)
    const apres = await cloche('Direction')
    expect(apres.filter((x) => !x.lue).map((x) => x.texte)).toEqual(['Arrivée après'])
    // Sans heure : tout le reste de la fenêtre.
    expect(await ok(direction, 'marquer_lues', { p_jusqu_a: null })).toBe(1)
  })

  test('une notification hors de la fenêtre n’est pas marquée', async () => {
    const r = await admin
      .from('notifications')
      .insert({ texte: 'Vieille', pour_personne: jeu.personnes.Ana, cree_a: new Date(Date.now() - 4 * 86_400_000).toISOString() })
      .select('id')
      .single()
    if (r.error) throw new Error(JSON.stringify(r.error))
    expect(await ok(await en('Ana'), 'marquer_lues')).toBe(1)
    expect(await lues()).toEqual([`${n.ana}:${jeu.personnes.Ana}`])
  })

  test('sans session : les deux fonctions refusées (42501), rien ne change', async () => {
    const c = anonyme()
    expect((await appel(c, 'mes_notifications')).code).toBe('42501')
    expect((await appel(c, 'marquer_lues')).code).toBe('42501')
    expect(await lues()).toEqual([])
  })

  test('personne désactivée, session encore valide : refusée (42501), rien ne change', async () => {
    const marta = await en('Marta')
    const r = await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Marta)
    expect(r.error).toBeNull()
    expect((await appel(marta, 'mes_notifications')).code).toBe('42501')
    expect((await appel(marta, 'marquer_lues')).code).toBe('42501')
    expect(await lues()).toEqual([])
  })
})

describe('événements de la spec (§ 5.5) : destinataires et texte, une seule ligne par cloche', () => {
  const TOUS: Prenom[] = ['Ana', 'Marta', 'Elena', 'Sofia', 'Direction']

  /** Lance l'action et renvoie, pour chaque personne, les textes NOUVEAUX dans sa cloche. */
  async function nouveautes(action: () => Promise<unknown>): Promise<Record<Prenom, string[]>> {
    const avant = new Map<Prenom, Set<string>>()
    for (const p of TOUS) avant.set(p, new Set((await cloche(p)).map((x) => x.id)))
    await action()
    const apres = {} as Record<Prenom, string[]>
    for (const p of TOUS) apres[p] = (await cloche(p)).filter((x) => !avant.get(p)!.has(x.id)).map((x) => x.texte)
    return apres
  }

  const personne: Record<Prenom, string[]> = { Ana: [], Marta: [], Elena: [], Sofia: [], Direction: [] }
  const encadrement = (texte: string) => ({ ...personne, Sofia: [texte], Direction: [texte] })

  test('un employé a terminé toutes ses chambres → direction et contrôleuse', async () => {
    const ana = await en('Ana')
    expect(await nouveautes(() => ok(ana, 'terminer', { p_menage: jeu.menages['101'] }))).toEqual(personne)
    expect(await nouveautes(() => ok(ana, 'terminer', { p_menage: jeu.menages['102'] }))).toEqual(
      encadrement('Ana a terminé toutes ses chambres'),
    )
  })

  test('signalement sans photo puis avec photo → direction et contrôleuse, une fois chacune', async () => {
    const ana = await en('Ana')
    const base = { p_chambre: jeu.chambres['101'], p_detail: null }
    expect(await nouveautes(() => ok(ana, 'signaler', { ...base, p_motifs: ['Ampoule'], p_photo: null }))).toEqual(
      encadrement('Ana signale « Ampoule », chambre 101'),
    )
    const photo = `${jeu.jour}/${jeu.chambres['101']}/${crypto.randomUUID()}.jpg`
    expect(await nouveautes(() => ok(ana, 'signaler', { ...base, p_motifs: [], p_photo: photo }))).toEqual(
      encadrement('Ana signale un problème, chambre 101 (photo jointe)'),
    )
  })

  test('client présent → direction et contrôleuse', async () => {
    const ana = await en('Ana')
    expect(
      await nouveautes(() => ok(ana, 'client_present', { p_menage: jeu.menages['102'], p_present: true })),
    ).toEqual(encadrement('Client présent, chambre 102 (Ana)'))
  })

  test('chambre passée en priorité → l’employé concerné seulement', async () => {
    const direction = await en('Direction')
    expect(
      await nouveautes(() => ok(direction, 'deplacer_priorite', { p_menage: jeu.menages['102'], p_rang: 1 })),
    ).toEqual({ ...personne, Ana: ['La direction a changé l’ordre de vos chambres : la 102 passe en n° 1'] })
  })

  test('chambre à reprendre → l’employé concerné seulement', async () => {
    await ok(await en('Ana'), 'terminer', { p_menage: jeu.menages['101'] })
    const sofia = await en('Sofia')
    expect(
      await nouveautes(() => ok(sofia, 'renvoyer', { p_menage: jeu.menages['101'], p_motif: 'Poussière' })),
    ).toEqual({ ...personne, Ana: ['Chambre 101 à reprendre : Poussière'] })
  })

  test('liste envoyée puis mise à jour → chaque employé dont la liste a changé, une seule notification de liste', async () => {
    const direction = await en('Direction')
    const preparer = (chambre: '103' | '202', qui: 'Ana' | 'Elena') =>
      ok(direction, 'preparer', {
        p_jour: jeu.jour, p_chambre: jeu.chambres[chambre], p_choix: 'depart', p_personne: jeu.personnes[qui],
      })
    await preparer('103', 'Ana')
    await preparer('202', 'Elena')
    expect(await nouveautes(() => ok(direction, 'envoyer_preparation', { p_jour: jeu.jour }))).toEqual({
      ...personne,
      Ana: ['La direction a mis votre liste à jour : 3 chambres à faire'],
      Elena: ['La direction a mis votre liste à jour : 1 chambre à faire'],
    })
    // Nouvel envoi qui ne touche qu'Ana : sa notification de liste est remplacée, pas ajoutée.
    await ok(direction, 'preparer', {
      p_jour: jeu.jour, p_chambre: jeu.chambres['103'], p_choix: 'rien', p_personne: jeu.personnes.Ana,
    })
    expect(await nouveautes(() => ok(direction, 'envoyer_preparation', { p_jour: jeu.jour }))).toEqual({
      ...personne,
      Ana: ['La direction a mis votre liste à jour : 2 chambres à faire'],
    })
    expect((await cloche('Ana')).filter((x) => x.texte.includes('liste'))).toHaveLength(1)
  })
})
