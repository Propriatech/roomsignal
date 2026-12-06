import { describe, expect, it } from 'vitest'
import { dateLongue, decaler, heure, horodatage, jourDans } from '../../src/lib/jour'

describe('jour', () => {
  it('jourDans : jour local avant minuit à Zurich', () => {
    expect(jourDans('Europe/Zurich', new Date('2026-12-02T22:30:00Z'))).toBe('2026-12-02')
  })
  it('jourDans : jour suivant après minuit à Zurich', () => {
    expect(jourDans('Europe/Zurich', new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03')
  })
  it('heure : format 10 h 42', () => {
    expect(heure('2026-12-02T09:42:00Z', 'Europe/Zurich')).toBe('10 h 42')
  })
  it('dateLongue : Mercredi 2 décembre', () => {
    expect(dateLongue('2026-12-02')).toBe('Mercredi 2 décembre')
  })
  it('decaler : passage d’année', () => {
    expect(decaler('2026-12-31', 1)).toBe('2027-01-01')
  })

  // Passage à l'heure d'été à Zurich : dimanche 29 mars 2026, 2 h → 3 h (01:00 UTC).
  it('jourDans : nuit du passage à l’heure d’été', () => {
    expect(jourDans('Europe/Zurich', new Date('2026-03-28T23:30:00Z'))).toBe('2026-03-29')
    expect(jourDans('Europe/Zurich', new Date('2026-03-28T22:59:00Z'))).toBe('2026-03-28')
  })
  it('heure : avant et après le passage à l’heure d’été', () => {
    expect(heure('2026-03-29T00:30:00Z', 'Europe/Zurich')).toBe('1 h 30') // encore UTC+1
    expect(heure('2026-03-29T01:30:00Z', 'Europe/Zurich')).toBe('3 h 30') // déjà UTC+2
    expect(heure('2026-07-01T08:05:00Z', 'Europe/Zurich')).toBe('10 h 05')
  })
  it('jourDans : retour à l’heure d’hiver (25 octobre 2026)', () => {
    expect(jourDans('Europe/Zurich', new Date('2026-10-24T22:30:00Z'))).toBe('2026-10-25') // UTC+2
    expect(jourDans('Europe/Zurich', new Date('2026-10-25T22:30:00Z'))).toBe('2026-10-25') // UTC+1
  })
  it('decaler : fins de mois et 29 février', () => {
    expect(decaler('2026-02-28', 1)).toBe('2026-03-01')
    expect(decaler('2028-02-28', 1)).toBe('2028-02-29')
    expect(decaler('2026-04-30', 1)).toBe('2026-05-01')
  })
  it('decaler : n négatif', () => {
    expect(decaler('2026-03-01', -1)).toBe('2026-02-28')
    expect(decaler('2028-03-01', -1)).toBe('2028-02-29')
    expect(decaler('2027-01-01', -1)).toBe('2026-12-31')
    expect(decaler('2026-12-02', -30)).toBe('2026-11-02')
  })
  it('decaler : n = 0', () => {
    expect(decaler('2026-12-02', 0)).toBe('2026-12-02')
  })
  it('horodatage : format de la base (+00:00), relu par heure()', () => {
    const h = horodatage(new Date('2026-12-02T09:42:00Z'))
    expect(h).toBe('2026-12-02T09:42:00.000+00:00')
    expect(heure(h, 'Europe/Zurich')).toBe('10 h 42')
  })
})

describe('dateLongue : le premier du mois', () => {
  it('« 1er » le premier jour du mois, le nombre seul ensuite', () => {
    expect(dateLongue('2026-12-01')).toBe('Mardi 1er décembre')
    expect(dateLongue('2027-01-01')).toBe('Vendredi 1er janvier')
    expect(dateLongue('2026-12-31')).toBe('Jeudi 31 décembre')
  })
})
