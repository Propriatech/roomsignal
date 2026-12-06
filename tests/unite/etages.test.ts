// Nom d'un étage (titres des groupes de chambres).
import { expect, test } from 'vitest'
import { nomEtage } from '@/lib/etages'

test('nomEtage : rez-de-chaussée, 1er, 2e, sans étage', () => {
  expect(nomEtage(0)).toBe('Rez-de-chaussée')
  expect(nomEtage(1)).toBe('1er étage')
  expect(nomEtage(2)).toBe('2e étage')
  expect(nomEtage(200)).toBe('200e étage')
  expect(nomEtage(null)).toBe('Autres')
})

test('nomEtage : sous le rez-de-chaussée, « Sous-sol 1 » à « Sous-sol 5 » (la base accepte -5)', () => {
  expect(nomEtage(-1)).toBe('Sous-sol 1')
  expect(nomEtage(-2)).toBe('Sous-sol 2')
  expect(nomEtage(-5)).toBe('Sous-sol 5')
})
