import { describe, expect, it } from 'vitest'
import { resumeDemain } from '@/lib/demain'
import { estIOS, etatPush, memesOctets, octetsDeCle, type Appareil } from '@/lib/push-etat'
import { endpointPushValide, MAX_TEXTE_PUSH, messagePush } from '../../supabase/functions/_shared/outils'

const pret: Appareil = { cle: 'BCle', saitRecevoir: true, ios: false, permission: 'default', abonne: false }

describe('etatPush', () => {
  it('indisponible sans clé de l’hôtel, quel que soit l’appareil', () => {
    expect(etatPush({ ...pret, cle: '', permission: 'granted', abonne: true })).toBe('indisponible')
  })
  it('iPhone dans Safari : il faut passer par l’icône de l’écran d’accueil', () => {
    expect(etatPush({ ...pret, saitRecevoir: false, ios: true })).toBe('a-installer')
  })
  it('navigateur qui ne sait pas recevoir, hors iPhone : indisponible', () => {
    expect(etatPush({ ...pret, saitRecevoir: false })).toBe('indisponible')
  })
  it('refusé, activé, à activer', () => {
    expect(etatPush({ ...pret, permission: 'denied' })).toBe('refuse')
    expect(etatPush({ ...pret, permission: 'granted', abonne: true })).toBe('active')
    expect(etatPush({ ...pret, permission: 'granted', abonne: false })).toBe('a-activer')
    expect(etatPush(pret)).toBe('a-activer')
  })
})

describe('estIOS', () => {
  it('reconnaît iPhone, iPad et l’iPad qui se dit Mac', () => {
    expect(estIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(estIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(estIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(estIOS('Mozilla/5.0 (Linux; Android 15)', 5)).toBe(false)
  })
})

describe('clé publique', () => {
  it('base64 « url » vers octets, et comparaison', () => {
    const o = octetsDeCle('AQID_-8')
    expect([...o]).toEqual([1, 2, 3, 255, 239])
    expect(memesOctets(new Uint8Array([1, 2, 3, 255, 239]).buffer, o)).toBe(true)
    expect(memesOctets(new Uint8Array([1, 2, 3]).buffer, o)).toBe(false)
    expect(memesOctets(null, o)).toBe(false)
  })
})

describe('endpointPushValide', () => {
  it('accepte les services de notifications connus', () => {
    expect(endpointPushValide('https://web.push.apple.com/QAbc-123')).toBe(true)
    expect(endpointPushValide('https://fcm.googleapis.com/fcm/send/abc:APA91b')).toBe(true)
    expect(endpointPushValide('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true)
  })
  it('refuse tout le reste', () => {
    for (const mauvais of [
      'http://web.push.apple.com/abc',
      'https://exemple.com/abc',
      'https://push.apple.com.exemple.com/abc',
      'https://exemple.com/web.push.apple.com',
      'https://fauxpush.apple.com.evil/abc',
      'https://evilpush.apple.com/abc',
      'https://moi:secret@web.push.apple.com/abc',
      'https://web.push.apple.com:8443/abc',
      'https://127.0.0.1/abc',
      '',
      null,
      42,
    ]) {
      expect(endpointPushValide(mauvais), String(mauvais)).toBe(false)
    }
  })
})

describe('messagePush', () => {
  it('porte l’id, le titre et le texte', () => {
    expect(JSON.parse(messagePush('i', 'Chambre 12 à reprendre'))).toEqual({ id: 'i', titre: 'RoomSignal', texte: 'Chambre 12 à reprendre' })
  })
  it('coupe un texte trop long', () => {
    const m = JSON.parse(messagePush('i', 'x'.repeat(1000))) as { texte: string }
    expect(m.texte.length).toBe(MAX_TEXTE_PUSH)
    expect(m.texte.endsWith('…')).toBe(true)
  })
})

describe('resumeDemain', () => {
  it('accorde et omet les zéros', () => {
    expect(resumeDemain([{ type: 'depart' }, { type: 'depart' }, { type: 'recouche' }])).toBe('3 chambres : 2 départs, 1 recouche')
    expect(resumeDemain([{ type: 'recouche' }])).toBe('1 chambre : 1 recouche')
    expect(resumeDemain([{ type: 'depart' }])).toBe('1 chambre : 1 départ')
  })
})
