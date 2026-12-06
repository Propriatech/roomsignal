import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effacerCode, lireCode, marquerVu, poserCode, surEvenementAuth } from '@/lib/code-en-attente'

const NADIA = { personneId: 'n1', prenom: 'Nadia', code: '482917', cas: 'creation' as const }
const MARTA = { personneId: 'm1', prenom: 'Marta', code: '739154', cas: 'changement' as const }

// Faux stockages du navigateur, espionnés : le module ne doit JAMAIS y écrire.
function fauxStockage() {
  return { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn(), key: vi.fn(), length: 0 }
}
let local: ReturnType<typeof fauxStockage>
let session: ReturnType<typeof fauxStockage>

beforeEach(() => {
  effacerCode()
  local = fauxStockage()
  session = fauxStockage()
  vi.stubGlobal('localStorage', local)
  vi.stubGlobal('sessionStorage', session)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('code en attente', () => {
  it('poserCode le garde, pas encore « vu »', () => {
    poserCode(NADIA)
    expect(lireCode()).toEqual({ ...NADIA, vu: false })
  })

  it('un second code remplace le premier (c’est l’écran qui empêche d’en produire un second)', () => {
    poserCode(NADIA)
    poserCode(MARTA)
    expect(lireCode()?.prenom).toBe('Marta')
  })

  it('marquerVu', () => {
    poserCode(NADIA)
    marquerVu()
    expect(lireCode()?.vu).toBe(true)
    effacerCode()
    marquerVu() // sans code : sans effet
    expect(lireCode()).toBeNull()
  })

  it('« J’ai noté le code » (effacerCode) l’oublie', () => {
    poserCode(NADIA)
    effacerCode()
    expect(lireCode()).toBeNull()
  })

  it('déconnexion (événement SIGNED_OUT) l’oublie, les autres événements non', () => {
    poserCode(NADIA)
    surEvenementAuth('TOKEN_REFRESHED')
    surEvenementAuth('SIGNED_IN')
    expect(lireCode()).not.toBeNull()
    surEvenementAuth('SIGNED_OUT')
    expect(lireCode()).toBeNull()
  })

  it('n’écrit jamais dans localStorage ni sessionStorage', () => {
    poserCode(NADIA)
    marquerVu()
    lireCode()
    effacerCode()
    surEvenementAuth('SIGNED_OUT')
    for (const s of [local, session]) {
      expect(s.setItem).not.toHaveBeenCalled()
      expect(s.getItem).not.toHaveBeenCalled()
      expect(s.removeItem).not.toHaveBeenCalled()
      expect(s.clear).not.toHaveBeenCalled()
    }
  })
})
