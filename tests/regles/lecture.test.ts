// Règles de lecture : chaque rôle ne voit que ce qui le concerne, personne n'écrit directement.
import { beforeEach, describe, expect, test } from 'vitest'
import { decaler } from '../../src/lib/jour'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu, type Prenom } from '../outils'

// Toutes les tables lisibles par une session, avec leurs colonnes lisibles (personnes : sans code_empreinte ni compte_id).
const LECTURE: Record<string, string> = {
  reglages: '*',
  types_chambre: '*',
  chambres: '*',
  personnes: 'id, prenom, role, active',
  journees: '*',
  menages: '*',
  preparation: '*',
  signalements: '*',
  notifications: '*',
  notifications_lues: '*',
  activite: '*',
}
const TABLES = Object.keys(LECTURE)
// Réservée à la clé de service : ni lecture ni écriture pour aucune session.
const FERMEE = 'tentatives_connexion'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Ligne = Record<string, any>

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = (c: Client, nom: string) => c.from(nom as any) as any

async function lire(c: Client, nom: string): Promise<{ data: Ligne[] | null; error: { code?: string } | null }> {
  return await table(c, nom).select(LECTURE[nom] ?? '*')
}

async function lignes(c: Client, nom: string, colonnes = LECTURE[nom]): Promise<Ligne[]> {
  const r = await table(c, nom).select(colonnes)
  if (r.error) throw new Error(`${nom} : ${JSON.stringify(r.error)}`)
  return r.data as Ligne[]
}

const ids = (l: Ligne[]) => l.map((x) => x.id).sort()

/** Ajoute (clé de service) de quoi tester : veille, préparation, signalements, notifications, activité. */
async function completer(jeu: Jeu) {
  const hier = decaler(jeu.jour, -1)
  const ok = <T>(r: { data: T; error: unknown }) => {
    if (r.error) throw new Error(JSON.stringify(r.error))
    return r.data as Ligne[]
  }
  ok(await admin.from('journees').insert({ jour: hier, envoyee_a: new Date().toISOString() }).select())
  const [menageHier] = ok(
    await admin
      .from('menages')
      .insert({ jour: hier, chambre_id: jeu.chambres['101'], type: 'depart', personne_id: jeu.personnes.Ana, priorite: 1 })
      .select('id'),
  )
  ok(
    await admin
      .from('preparation')
      .insert({ jour: decaler(jeu.jour, 1), chambre_id: jeu.chambres['103'], choix: 'depart', personne_id: jeu.personnes.Elena })
      .select(),
  )
  const sig = ok(
    await admin
      .from('signalements')
      .insert([
        { jour: jeu.jour, chambre_id: jeu.chambres['101'], personne_id: jeu.personnes.Ana, motifs: ['Ampoule'] },
        { jour: jeu.jour, chambre_id: jeu.chambres['201'], personne_id: jeu.personnes.Marta, motifs: ['Fuite'] },
        { jour: hier, chambre_id: jeu.chambres['102'], personne_id: jeu.personnes.Ana, motifs: ['Minibar'] },
      ])
      .select('id'),
  )
  const notif = ok(
    await admin
      .from('notifications')
      .insert([
        { texte: 'Pour Ana', pour_personne: jeu.personnes.Ana },
        { texte: 'Pour Marta', pour_personne: jeu.personnes.Marta },
        { texte: 'Pour la direction', pour_role: 'direction' },
        { texte: 'Pour la contrôleuse', pour_role: 'controleuse' },
      ])
      .select('id'),
  )
  ok(
    await admin
      .from('notifications_lues')
      .insert([
        { notification_id: notif[0].id, personne_id: jeu.personnes.Ana },
        { notification_id: notif[1].id, personne_id: jeu.personnes.Marta },
      ])
      .select(),
  )
  ok(await admin.from('activite').insert({ jour: jeu.jour, texte: 'Journée envoyée' }).select())
  ok(await admin.from('tentatives_connexion').insert({ appareil: 'appareil-essai', ip: '192.0.2.1' }).select())
  return {
    menageHier: menageHier.id as string,
    sigAnaJour: sig[0].id as string,
    sigMartaJour: sig[1].id as string,
    sigAnaHier: sig[2].id as string,
    notifAna: notif[0].id as string,
    notifMarta: notif[1].id as string,
    notifDirection: notif[2].id as string,
    notifControleuse: notif[3].id as string,
  }
}

let jeu: Jeu
let extra: Awaited<ReturnType<typeof completer>>

beforeEach(async () => {
  jeu = await remettreAZero()
  extra = await completer(jeu)
})

describe('règles de lecture', () => {
  test('sans session : aucune ligne nulle part', async () => {
    // anon n'a aucun droit sur aucune table : refus « permission denied » (42501), pas une liste vide.
    const c = anonyme()
    for (const nom of [...TABLES, FERMEE]) {
      const r = await lire(c, nom)
      expect(r.error?.code, nom).toBe('42501')
      expect(r.data, nom).toBeNull()
    }
  })

  test('Ana lit ses 2 ménages du jour, pas celui de Marta', async () => {
    const menages = await lignes(await en('Ana'), 'menages')
    expect(menages).toHaveLength(2)
    expect(ids(menages)).toEqual([jeu.menages['101'], jeu.menages['102']].sort())
    expect(menages.every((m) => m.jour === jeu.jour)).toBe(true)
  })

  test('Ana ne lit ni preparation, ni personnes des autres, ni signalements des autres', async () => {
    const ana = await en('Ana')
    expect(await lignes(ana, 'preparation')).toEqual([])
    expect(await lignes(ana, 'journees')).toEqual([])
    expect(await lignes(ana, 'activite')).toEqual([])

    const personnes = await lignes(ana, 'personnes')
    expect(ids(personnes)).toEqual([jeu.personnes.Ana])

    // Seulement son propre signalement du jour.
    const sig = await lignes(ana, 'signalements')
    expect(ids(sig)).toEqual([extra.sigAnaJour])

    // Ses notifications seulement, et ses propres marques de lecture.
    expect(ids(await lignes(ana, 'notifications'))).toEqual([extra.notifAna])
    const lues = await lignes(ana, 'notifications_lues')
    expect(lues.map((l) => l.personne_id)).toEqual([jeu.personnes.Ana])

    // Ce qui est commun à tous : réglages, types, chambres.
    expect(await lignes(ana, 'reglages')).toHaveLength(1)
    expect(await lignes(ana, 'types_chambre')).toHaveLength(5)
    expect(await lignes(ana, 'chambres')).toHaveLength(6)
  })

  test('Sofia lit les 3 ménages du jour et tous les signalements du jour', async () => {
    const sofia = await en('Sofia')
    const menages = await lignes(sofia, 'menages')
    expect(ids(menages)).toEqual(Object.values(jeu.menages).sort())
    expect(ids(menages)).not.toContain(extra.menageHier)

    expect(ids(await lignes(sofia, 'signalements'))).toEqual([extra.sigAnaJour, extra.sigMartaJour].sort())

    // Prénoms de toutes les personnes.
    const personnes = await lignes(sofia, 'personnes', 'id, prenom')
    expect(personnes.map((p) => p.prenom).sort()).toEqual(['Ana', 'Direction', 'Elena', 'Marta', 'Sofia'])

    expect(ids(await lignes(sofia, 'notifications'))).toEqual([extra.notifControleuse])
    expect(await lignes(sofia, 'preparation')).toEqual([])
    expect(await lignes(sofia, 'activite')).toEqual([])
  })

  test('Direction lit tout, y compris personnes sans code_empreinte', async () => {
    const direction = await en('Direction')
    const personnes = await lignes(direction, 'personnes')
    expect(personnes).toHaveLength(5)
    expect(personnes.every((p) => !('code_empreinte' in p))).toBe(true)

    // La colonne n'est jamais renvoyée, ni demandée seule, ni par « * ».
    const seule = await table(direction, 'personnes').select('code_empreinte')
    expect(seule.error?.code).toBe('42501')
    expect(seule.data).toBeNull()
    const tout = await table(direction, 'personnes').select('*')
    expect(tout.error?.code).toBe('42501')
    expect(tout.data).toBeNull()
    // L'identifiant du compte Auth n'est pas lisible non plus.
    const compte = await table(direction, 'personnes').select('compte_id')
    expect(compte.error?.code).toBe('42501')
    expect(compte.data).toBeNull()

    expect(await lignes(direction, 'menages')).toHaveLength(4) // 3 du jour + 1 de la veille
    expect(await lignes(direction, 'signalements')).toHaveLength(3)
    expect(await lignes(direction, 'preparation')).toHaveLength(1)
    expect(await lignes(direction, 'journees')).toHaveLength(2)
    expect(await lignes(direction, 'notifications')).toHaveLength(4)
    expect(await lignes(direction, 'notifications_lues')).toHaveLength(2)
    expect(await lignes(direction, 'activite')).toHaveLength(1)
    expect(await lignes(direction, 'chambres')).toHaveLength(6)
  })

  test('personne désactivée : sa session ne lit plus rien', async () => {
    const marta = await en('Marta')
    expect(await lignes(marta, 'menages')).toHaveLength(1)

    const r = await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Marta).select('id')
    expect(r.error).toBeNull()

    for (const nom of TABLES) {
      expect(await lignes(marta, nom), nom).toEqual([])
    }
  })

  test('compte Auth supprimé : le jeton encore valide ne lit plus rien', async () => {
    const marta = await en('Marta')
    expect(await lignes(marta, 'menages')).toHaveLength(1)

    const { data: ligne, error } = await admin.from('personnes').select('compte_id').eq('id', jeu.personnes.Marta).single()
    expect(error).toBeNull()
    const suppression = await admin.auth.admin.deleteUser(ligne!.compte_id!)
    expect(suppression.error).toBeNull()

    // Le jeton d'accès reste signé et non expiré, mais auth.uid() ne correspond plus à personne.
    const { data: session } = await marta.auth.getSession()
    expect(session.session?.access_token).toBeTruthy()
    for (const nom of TABLES) {
      expect(await lignes(marta, nom), nom).toEqual([])
    }
  })

  test('insert, update, delete directs refusés pour tous les rôles sur toutes les tables', async () => {
    const clients: [string, Client][] = [['anonyme', anonyme()]]
    for (const p of ['Ana', 'Marta', 'Elena', 'Sofia', 'Direction'] as Prenom[]) clients.push([p, await en(p)])

    // Une ligne plausible par table, et une colonne jamais nulle pour cibler update/delete.
    const essais: Record<string, { ligne: Ligne; cle: string; maj: Ligne }> = {
      reglages: { ligne: { id: true, nom_hotel: 'x' }, cle: 'id', maj: { nom_hotel: 'piraté' } },
      types_chambre: { ligne: { nom: 'Pirate' }, cle: 'id', maj: { nom: 'Pirate' } },
      chambres: { ligne: { numero: '999' }, cle: 'id', maj: { active: false } },
      personnes: { ligne: { prenom: 'Pirate', role: 'direction' }, cle: 'id', maj: { role: 'direction' } },
      journees: { ligne: { jour: '2000-01-01' }, cle: 'jour', maj: { envoyee_a: null } },
      menages: {
        ligne: { jour: jeu.jour, chambre_id: jeu.chambres['103'], type: 'depart', personne_id: jeu.personnes.Ana },
        cle: 'id',
        maj: { statut: 'controle' },
      },
      preparation: { ligne: { jour: jeu.jour, chambre_id: jeu.chambres['202'], choix: 'rien' }, cle: 'jour', maj: { choix: 'rien' } },
      signalements: {
        ligne: { jour: jeu.jour, chambre_id: jeu.chambres['101'], personne_id: jeu.personnes.Ana, motifs: ['Fuite'] },
        cle: 'id',
        maj: { detail: 'piraté' },
      },
      notifications: { ligne: { texte: 'piraté', pour_role: 'employe' }, cle: 'id', maj: { texte: 'piraté' } },
      notifications_lues: {
        ligne: { notification_id: extra.notifDirection, personne_id: jeu.personnes.Ana },
        cle: 'notification_id',
        maj: { personne_id: jeu.personnes.Ana },
      },
      activite: { ligne: { jour: jeu.jour, texte: 'piraté' }, cle: 'id', maj: { texte: 'piraté' } },
      tentatives_connexion: { ligne: { appareil: 'pirate', ip: '192.0.2.9' }, cle: 'id', maj: { ip: '192.0.2.9' } },
    }
    const toutes = [...TABLES, FERMEE]

    // Instantané avant (clé de service).
    const photo = async (nom: string) =>
      JSON.stringify((await lignes(admin, nom, '*')).map((l) => JSON.stringify(l)).sort())
    const avant: Record<string, string> = {}
    for (const nom of toutes) avant[nom] = await photo(nom)
    expect(JSON.parse(avant[FERMEE])).toHaveLength(1)

    await Promise.all(
      clients.flatMap(([qui, c]) =>
        toutes.map(async (nom) => {
          const { ligne, cle, maj } = essais[nom]
          if (nom === FERMEE) {
            // Pas même en lecture.
            const lu = await table(c, nom).select('*')
            expect(lu.error?.code, `${qui} select ${nom}`).toBe('42501')
            expect(lu.data, `${qui} select ${nom}`).toBeNull()
          }
          const ins = await table(c, nom).insert(ligne)
          expect(ins.error?.code, `${qui} insert ${nom}`).toBe('42501')
          const upd = await table(c, nom).update(maj).not(cle, 'is', null)
          expect(upd.error?.code, `${qui} update ${nom}`).toBe('42501')
          const del = await table(c, nom).delete().not(cle, 'is', null)
          expect(del.error?.code, `${qui} delete ${nom}`).toBe('42501')
        }),
      ),
    )

    // Rien n'a bougé.
    for (const nom of toutes) expect(await photo(nom), nom).toBe(avant[nom])
  }, 90_000) // 6 clients × 12 tables × 3 écritures
})
