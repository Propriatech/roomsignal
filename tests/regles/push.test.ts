// Alertes sur le téléphone verrouillé (migration 0016) : abonner_push, desabonner_push, push_a_envoyer.
// La table abonnements_push est fermée au navigateur ; seule la fonction Edge `pousser` (clé de service + jeton
// gardé dans la base) apprend à quels téléphones envoyer, selon le même prédicat que la cloche.
import { beforeEach, describe, expect, test } from 'vitest'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu } from '../outils'

let jeu: Jeu
beforeEach(async () => {
  jeu = await remettreAZero()
})

const P256DH = 'BD7lquykfUnCuvlqmYreNPkxsQo9WG_hocHOPLqbDnREuK06BTn4CPhOweIzhCoReu9XW1oDPSBrLlWYbixaHUE'
const AUTH = 'V95jDJbjwqpJoYK5p5nVtw'
const tel = (n: number | string) => `https://web.push.apple.com/essai-${n}`

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (c: Client, f: string, args: Record<string, unknown>) => (c.rpc as any)(f, args) as Promise<{ data: any; error: { code: string; message: string } | null }>

async function abonner(c: Client, endpoint: string) {
  const r = await rpc(c, 'abonner_push', { p_endpoint: endpoint, p_p256dh: P256DH, p_auth: AUTH })
  if (r.error) throw new Error(JSON.stringify(r.error))
}

/** Toutes les lignes, lues avec la clé de service : [personne, endpoint]. */
async function lignes(): Promise<[string, string][]> {
  const r = await admin.from('abonnements_push').select('personne_id, endpoint').order('endpoint')
  if (r.error) throw new Error(JSON.stringify(r.error))
  return r.data.map((x) => [x.personne_id, x.endpoint])
}

describe('abonner_push et desabonner_push', () => {
  test('enregistre le téléphone pour la personne connectée ; le réenregistrer ne crée pas de doublon', async () => {
    const ana = await en('Ana')
    await abonner(ana, tel(1))
    await abonner(ana, tel(1))
    expect(await lignes()).toEqual([[jeu.personnes.Ana, tel(1)]])
  })

  test('le même téléphone repris par une autre personne change de propriétaire', async () => {
    await abonner(await en('Ana'), tel(1))
    await abonner(await en('Marta'), tel(1))
    expect(await lignes()).toEqual([[jeu.personnes.Marta, tel(1)]])
  })

  test('5 téléphones au plus par personne : le plus ancien cède sa place', async () => {
    const ana = await en('Ana')
    for (let i = 1; i <= 6; i++) await abonner(ana, tel(i))
    expect((await lignes()).map(([, e]) => e)).toEqual([2, 3, 4, 5, 6].map(tel))
  })

  test('refuse une adresse qui n’est pas celle d’un service de notifications, et des clés mal formées', async () => {
    const ana = await en('Ana')
    for (const endpoint of [
      'https://exemple.com/abc',
      'http://web.push.apple.com/abc',
      'https://web.push.apple.com.exemple.com/abc',
      'https://moi@web.push.apple.com/abc',
      'https://web.push.apple.com:8443/abc',
      'https://127.0.0.1/abc',
      '',
    ]) {
      const r = await rpc(ana, 'abonner_push', { p_endpoint: endpoint, p_p256dh: P256DH, p_auth: AUTH })
      expect(r.error?.code, endpoint).toBe('P0001')
    }
    for (const [p256dh, auth] of [['court', AUTH], [P256DH, 'x'], [`${P256DH}!`, AUTH], [null, AUTH], [P256DH, null]]) {
      const r = await rpc(ana, 'abonner_push', { p_endpoint: tel(1), p_p256dh: p256dh, p_auth: auth })
      expect(r.error?.code).toBe('P0001')
    }
    expect(await lignes()).toEqual([])
  })

  test('desabonner_push ne retire que son propre téléphone', async () => {
    const ana = await en('Ana')
    const marta = await en('Marta')
    await abonner(ana, tel(1))
    await abonner(marta, tel(2))
    expect((await rpc(marta, 'desabonner_push', { p_endpoint: tel(1) })).error).toBeNull()
    expect(await lignes()).toHaveLength(2)
    expect((await rpc(ana, 'desabonner_push', { p_endpoint: tel(1) })).error).toBeNull()
    expect(await lignes()).toEqual([[jeu.personnes.Marta, tel(2)]])
  })

  test('sans session : refusé', async () => {
    const a = anonyme()
    expect((await rpc(a, 'abonner_push', { p_endpoint: tel(1), p_p256dh: P256DH, p_auth: AUTH })).error).not.toBeNull()
    expect((await rpc(a, 'desabonner_push', { p_endpoint: tel(1) })).error).not.toBeNull()
    expect(await lignes()).toEqual([])
  })

  test('personne désactivée : sa session ne peut plus abonner de téléphone', async () => {
    const ana = await en('Ana')
    await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Ana)
    const r = await rpc(ana, 'abonner_push', { p_endpoint: tel(1), p_p256dh: P256DH, p_auth: AUTH })
    expect(r.error?.code).toBe('42501')
  })
})

describe('téléphone perdu, personne désactivée', () => {
  test('code changé (compte détaché) : tous les téléphones de la personne sont retirés, pas ceux des autres', async () => {
    const ana = await en('Ana')
    await abonner(ana, tel(1))
    await abonner(ana, tel(2))
    await abonner(await en('Marta'), tel(3))
    // Ce que fait la fonction `personnes` au changement de code : elle détache le compte.
    const r = await admin.from('personnes').update({ compte_id: null }).eq('id', jeu.personnes.Ana)
    expect(r.error).toBeNull()
    expect(await lignes()).toEqual([[jeu.personnes.Marta, tel(3)]])
  })

  test('personne désactivée : ses téléphones sont retirés, et ne reviennent pas si on la réactive', async () => {
    await abonner(await en('Ana'), tel(1))
    await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Ana)
    expect(await lignes()).toEqual([])
    await admin.from('personnes').update({ active: true }).eq('id', jeu.personnes.Ana)
    expect(await lignes()).toEqual([])
  })

  test('une autre modification de la personne (prénom) ne retire rien', async () => {
    await abonner(await en('Ana'), tel(1))
    await admin.from('personnes').update({ prenom: 'Ana' }).eq('id', jeu.personnes.Ana)
    expect(await lignes()).toEqual([[jeu.personnes.Ana, tel(1)]])
  })
})

describe('fermé au navigateur', () => {
  test('aucun rôle ne lit, n’écrit ni n’efface la table ; push_a_envoyer est interdite au site', async () => {
    await abonner(await en('Ana'), tel(1))
    for (const prenom of ['Ana', 'Sofia', 'Direction'] as const) {
      const c = await en(prenom)
      const lu = await c.from('abonnements_push').select('endpoint')
      expect(lu.data ?? [], prenom).toEqual([])
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ecrit = await (c.from('abonnements_push') as any).insert({ personne_id: jeu.personnes[prenom], endpoint: tel(9), p256dh: P256DH, auth: AUTH })
      expect(ecrit.error, prenom).not.toBeNull()
      const efface = await c.from('abonnements_push').delete().eq('endpoint', tel(1))
      expect(efface.data ?? [], prenom).toEqual([])
      const r = await rpc(c, 'push_a_envoyer', { p_notification: jeu.personnes.Ana, p_jeton: 'x'.repeat(40) })
      expect(r.error, prenom).not.toBeNull()
    }
    const a = anonyme()
    expect((await a.from('abonnements_push').select('endpoint')).data ?? []).toEqual([])
    expect((await rpc(a, 'push_a_envoyer', { p_notification: jeu.personnes.Ana, p_jeton: 'x'.repeat(40) })).error).not.toBeNull()
    expect(await lignes()).toEqual([[jeu.personnes.Ana, tel(1)]])
  })
})

describe('push_a_envoyer (clé de service)', () => {
  test('jeton faux, vide ou absent : aucune ligne, même avec la clé de service', async () => {
    await abonner(await en('Ana'), tel(1))
    const n = await admin.from('notifications').insert({ texte: 'Pour Ana', pour_personne: jeu.personnes.Ana }).select('id').single()
    for (const jeton of ['x'.repeat(64), '', null]) {
      const r = await rpc(admin, 'push_a_envoyer', { p_notification: n.data!.id, p_jeton: jeton })
      expect(r.error).toBeNull()
      expect(r.data).toEqual([])
    }
  })
})
