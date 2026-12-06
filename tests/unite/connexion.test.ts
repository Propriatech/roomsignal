// Logique pure de la connexion : décision de blocage, empreinte, codes, IP.
import { createHmac } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  appareilValide,
  codeEvident,
  codeValide,
  decider,
  empreinte,
  debutFenetre,
  FENETRE_MS,
  genererCode,
  ipDe,
  type Tentative,
} from '../../supabase/functions/_shared/outils'

const MAINTENANT = new Date('2026-12-02T12:00:00.000Z')
const ilYa = (minutes: number) => new Date(MAINTENANT.getTime() - minutes * 60_000).toISOString()
const plus15 = (iso: string) => new Date(Date.parse(iso) + FENETRE_MS).toISOString()
const echecs = (n: number, appareil: string, ip: string, minutes = (i: number) => 10 - i * 0.5): Tentative[] =>
  Array.from({ length: n }, (_, i) => ({ appareil, ip, cree_a: ilYa(minutes(i)) }))

describe('decider : par appareil', () => {
  it('aucun échec : pas bloqué, 4 essais restants si celui-ci échoue', () => {
    expect(decider([], 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 })
  })
  it('essais_restants descend de 4 à 0 avec 0 à 4 échecs', () => {
    for (let n = 0; n <= 4; n++) {
      expect(decider(echecs(n, 'A', '1.1.1.1'), 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 - n })
    }
  })
  it('5 échecs : bloqué, jusqu’à la sortie du plus ancien de la fenêtre', () => {
    const t = echecs(5, 'A', '1.1.1.1')
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[0].cree_a) })
  })
  it('l’ordre des tentatives reçues ne change rien', () => {
    const t = echecs(5, 'A', '1.1.1.1')
    expect(decider([...t].reverse(), 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[0].cree_a) })
  })
  it('7 échecs (appels simultanés) : bloqué jusqu’à ce qu’il n’en reste que 4', () => {
    const t = echecs(7, 'A', '1.1.1.1', (i) => 14 - i) // 14, 13, … 8 minutes
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[2].cree_a) })
  })
  it('compte l’appareil quelle que soit l’IP', () => {
    const t = [...echecs(3, 'A', '1.1.1.1'), ...echecs(2, 'A', '2.2.2.2')]
    expect(decider(t, 'A', '3.3.3.3', MAINTENANT).bloque).toBe(true)
  })
  it('les échecs d’un autre appareil (autre IP) ne comptent pas', () => {
    expect(decider(echecs(5, 'B', '9.9.9.9'), 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 })
  })
  it('un autre appareil sur la même IP n’est pas bloqué, ni privé d’essais', () => {
    expect(decider(echecs(5, 'B', '1.1.1.1'), 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 })
  })
})

describe('decider : fenêtre de 15 minutes', () => {
  it('un échec de plus de 15 minutes ne compte plus', () => {
    const t = [...echecs(4, 'A', '1.1.1.1'), { appareil: 'A', ip: '1.1.1.1', cree_a: ilYa(15.01) }]
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 0 })
  })
  it('à 15 minutes pile, l’échec compte encore (borne incluse, comme la purge et la lecture)', () => {
    const t = [...echecs(4, 'A', '1.1.1.1'), { appareil: 'A', ip: '1.1.1.1', cree_a: ilYa(15) }]
    expect(ilYa(15)).toBe(debutFenetre(MAINTENANT).toISOString())
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT).bloque).toBe(true)
  })
  it('1 ms au-delà de 15 minutes, il est sorti', () => {
    const t = [...echecs(4, 'A', '1.1.1.1'), { appareil: 'A', ip: '1.1.1.1', cree_a: new Date(debutFenetre(MAINTENANT).getTime() - 1).toISOString() }]
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 0 })
  })
  it('juste avant 15 minutes, il compte encore', () => {
    const t = [...echecs(4, 'A', '1.1.1.1'), { appareil: 'A', ip: '1.1.1.1', cree_a: ilYa(14.99) }]
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT).bloque).toBe(true)
  })
  it('jusqua est le dernier instant bloqué : 1 ms après, l’appareil repasse', () => {
    const t = echecs(5, 'A', '1.1.1.1')
    const d = decider(t, 'A', '1.1.1.1', MAINTENANT)
    if (!d.bloque) throw new Error('devait être bloqué')
    expect(decider(t, 'A', '1.1.1.1', new Date(Date.parse(d.jusqua))).bloque).toBe(true)
    expect(decider(t, 'A', '1.1.1.1', new Date(Date.parse(d.jusqua) + 1))).toEqual({ bloque: false, essais_restants: 0 })
  })
  it('un échec daté APRÈS maintenant (appel simultané) compte : pas de borne haute', () => {
    const futur = new Date(MAINTENANT.getTime() + 50).toISOString()
    const t = [...echecs(4, 'A', '1.1.1.1'), { appareil: 'A', ip: '1.1.1.1', cree_a: futur }]
    expect(decider(t, 'A', '1.1.1.1', MAINTENANT).bloque).toBe(true)
    expect(decider(echecs(3, 'A', '1.1.1.1').concat({ appareil: 'A', ip: '1.1.1.1', cree_a: futur }), 'A', '1.1.1.1', MAINTENANT)).toEqual({
      bloque: false,
      essais_restants: 0,
    })
  })
  it('deux appels parallèles avec 4 échecs avant eux : celui qui voit l’autre est bloqué', () => {
    // Horloges : B est daté 30 ms avant A, mais B a lu après l'écriture de A, donc il voit la ligne de A.
    const avant = echecs(4, 'A', '1.1.1.1')
    const ligneA = { appareil: 'A', ip: '1.1.1.1', cree_a: new Date(MAINTENANT.getTime() + 30).toISOString() }
    expect(decider([...avant, ligneA], 'A', '1.1.1.1', MAINTENANT).bloque).toBe(true)
  })
  it('horodatage illisible ignoré', () => {
    expect(decider([{ appareil: 'A', ip: '1.1.1.1', cree_a: 'n’importe quoi' }], 'A', '1.1.1.1', MAINTENANT)).toEqual({
      bloque: false,
      essais_restants: 4,
    })
  })
})

describe('decider : par IP', () => {
  const trente = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ appareil: `app-${i}`, ip: '1.1.1.1', cree_a: ilYa(14 - i * 0.4) }))
  it('29 échecs sur 29 appareils de la même IP : pas bloqué', () => {
    expect(decider(trente(29), 'nouveau', '1.1.1.1', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 })
  })
  it('30 échecs : bloqué pour un nouvel appareil, jusqu’à la sortie du plus ancien', () => {
    const t = trente(30)
    expect(decider(t, 'nouveau', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[0].cree_a) })
  })
  it('30 échecs d’une autre IP : rien', () => {
    expect(decider(trente(30), 'nouveau', '2.2.2.2', MAINTENANT).bloque).toBe(false)
  })
  it('32 échecs : bloqué jusqu’à ce qu’il n’en reste que 29', () => {
    const t = trente(32)
    expect(decider(t, 'nouveau', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[2].cree_a) })
  })
  it('les deux limites atteintes : jusqua est la plus tardive', () => {
    const ip = trente(30) // plus ancien : il y a 14 min
    const app = echecs(5, 'nouveau', '7.7.7.7', (i) => 5 - i * 0.5) // plus ancien : il y a 5 min
    expect(decider([...ip, ...app], 'nouveau', '1.1.1.1', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(app[0].cree_a) })
  })
})

describe('decider : limite globale (toutes IP, tous appareils)', () => {
  // n échecs étalés sur 14 minutes, chacun avec son appareil et sa propre IP.
  const partout = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ appareil: `app-${i}`, ip: `ip-${i}`, cree_a: ilYa(14 - (i * 13) / n) }))
  it('299 échecs : pas bloqué', () => {
    expect(decider(partout(299), 'nouveau', 'ip-neuve', MAINTENANT)).toEqual({ bloque: false, essais_restants: 4 })
  })
  it('300 échecs : bloqué pour tout nouvel appareil et toute IP, jusqu’à la sortie du plus ancien', () => {
    const t = partout(300)
    expect(decider(t, 'nouveau', 'ip-neuve', MAINTENANT)).toEqual({ bloque: true, jusqua: plus15(t[0].cree_a) })
  })
  it('expiration : à jusqua encore bloqué, juste après le plus ancien est sorti et l’appel passe', () => {
    const t = partout(300)
    const d = decider(t, 'nouveau', 'ip-neuve', MAINTENANT)
    if (!d.bloque) throw new Error('devait être bloqué')
    expect(decider(t, 'nouveau', 'ip-neuve', new Date(Date.parse(d.jusqua))).bloque).toBe(true)
    expect(decider(t, 'nouveau', 'ip-neuve', new Date(Date.parse(d.jusqua) + 1)).bloque).toBe(false)
  })
  it('300 échecs vieux de plus de 15 minutes : rien', () => {
    const vieux = partout(300).map((x) => ({ ...x, cree_a: ilYa(16) }))
    expect(decider(vieux, 'nouveau', 'ip-neuve', MAINTENANT).bloque).toBe(false)
  })
})

describe('codes', () => {
  afterEach(() => vi.restoreAllMocks())
  it('codeValide : exactement 6 chiffres', () => {
    for (const ok of ['000000', '123456', '987650']) expect(codeValide(ok)).toBe(true)
    for (const ko of ['12345', '1234567', ' 12345', '12345 ', '12a456', '١٢٣٤٥٦', '', 123456, null, undefined, '12345\n']) {
      expect(codeValide(ko)).toBe(false)
    }
  })
  it('codeEvident : identiques, croissants, décroissants', () => {
    for (const c of ['000000', '999999', '123456', '012345', '456789', '987654', '543210']) expect(codeEvident(c)).toBe(true)
    for (const c of ['123457', '135790', '246810', '000001', '112233']) expect(codeEvident(c)).toBe(false)
  })
  it('genererCode : toujours 6 chiffres et jamais évident', () => {
    for (let i = 0; i < 2000; i++) {
      const c = genererCode()
      expect(codeValide(c)).toBe(true)
      expect(codeEvident(c)).toBe(false)
    }
  })
  it('genererCode : rejette le tirage biaisé et les suites évidentes, garde les zéros de tête (tirages imposés)', () => {
    // 4 294 000 000 est au-dessus de la limite sans biais ; 123456 et 3 000 111 111 (→ 111111) sont évidents.
    const tirages = [4_294_000_000, 123_456, 3_000_111_111, 42]
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(t: T): T => {
      ;(t as unknown as Uint32Array)[0] = tirages.shift()!
      return t
    })
    expect(genererCode()).toBe('000042')
    expect(tirages).toEqual([])
  })
})

describe('empreinte', () => {
  it('HMAC-SHA256 du code avec le secret pour clé, en hexadécimal', async () => {
    const attendu = createHmac('sha256', 'secret-essai').update('246810').digest('hex')
    expect(await empreinte('246810', 'secret-essai')).toBe(attendu)
    expect(attendu).toMatch(/^[0-9a-f]{64}$/)
  })
  it('dépend du secret et du code', async () => {
    expect(await empreinte('246810', 'a')).not.toBe(await empreinte('246810', 'b'))
    expect(await empreinte('246810', 'a')).not.toBe(await empreinte('246811', 'a'))
  })
  it('refuse un secret vide', async () => {
    await expect(empreinte('246810', '')).rejects.toThrow()
  })
})

describe('entrées', () => {
  it('appareilValide : chaîne non vide d’au plus 100 caractères', () => {
    expect(appareilValide('a')).toBe(true)
    expect(appareilValide('x'.repeat(100))).toBe(true)
    for (const ko of ['', 'x'.repeat(101), 12, null, undefined, {}]) expect(appareilValide(ko)).toBe(false)
  })
  it('ipDe : premier élément de x-forwarded-for', () => {
    expect(ipDe('203.0.113.5, 10.0.0.1')).toBe('203.0.113.5')
    expect(ipDe(' 2001:db8::1 ')).toBe('2001:db8::1')
    expect(ipDe(null)).toBeNull()
    expect(ipDe('')).toBeNull()
    expect(ipDe(' , 1.2.3.4')).toBeNull()
  })
})
