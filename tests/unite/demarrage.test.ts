// Décision au démarrage du site : que faire de la session gardée sur l'appareil ?
import { describe, expect, test } from 'vitest'
import { avisSurSortie, choisirPersonneGardee, decisionDemarrage } from '@/lib/demarrage'

describe('decisionDemarrage', () => {
  test('aucune session et pas d’erreur : connexion', () => {
    expect(decisionDemarrage({ sessionPresente: false, erreurSession: false, enLigne: true })).toBe('sans-session')
    expect(decisionDemarrage({ sessionPresente: false, erreurSession: false, enLigne: false })).toBe('sans-session')
  })

  test('erreur de getSession (jeton expiré, pas de réseau) : on garde la personne connue', () => {
    expect(decisionDemarrage({ sessionPresente: false, erreurSession: true, enLigne: false })).toBe('garder')
    expect(decisionDemarrage({ sessionPresente: false, erreurSession: true, enLigne: true })).toBe('garder')
  })

  test('session présente mais appareil hors ligne : on garde la personne connue', () => {
    expect(decisionDemarrage({ sessionPresente: true, erreurSession: false, enLigne: false })).toBe('garder')
  })

  test('session présente et en ligne : on demande qui est connecté', () => {
    expect(decisionDemarrage({ sessionPresente: true, erreurSession: false, enLigne: true })).toBe('resoudre')
  })
})

describe('choisirPersonneGardee', () => {
  const ana = { id: 'p-ana', prenom: 'Ana', role: 'employe' as const }
  test('même id que la session : reprise', () => expect(choisirPersonneGardee(ana, 'p-ana')).toEqual(ana))
  test('autre id : rien', () => expect(choisirPersonneGardee(ana, 'p-marta')).toBeNull())
  test('session illisible (id inconnu) : reprise de la dernière personne connue', () =>
    expect(choisirPersonneGardee(ana, undefined)).toEqual(ana))
  test('aucune personne gardée : rien', () => expect(choisirPersonneGardee(null, 'p-ana')).toBeNull())
})

describe('avisSurSortie : SIGNED_OUT venu d’ailleurs = session perdue', () => {
  test('jeton définitivement refusé (personne connectée, pas de déconnexion voulue ici) : avis « session perdue »', () => {
    expect(avisSurSortie({ evenement: 'SIGNED_OUT', voulueIci: false, personneConnue: true })).toBe(true)
  })
  test('déconnexion voulue par cet onglet (bouton, code changé soi-même, échec de connexion) : pas d’avis ajouté', () => {
    expect(avisSurSortie({ evenement: 'SIGNED_OUT', voulueIci: true, personneConnue: true })).toBe(false)
  })
  test('personne n’était connecté : pas d’avis', () => {
    expect(avisSurSortie({ evenement: 'SIGNED_OUT', voulueIci: false, personneConnue: false })).toBe(false)
  })
  test('autre événement : pas d’avis', () => {
    expect(avisSurSortie({ evenement: 'TOKEN_REFRESHED', voulueIci: false, personneConnue: true })).toBe(false)
  })
})
