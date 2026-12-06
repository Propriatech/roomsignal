import { afterEach, describe, expect, it, vi } from 'vitest'
import { uuid } from '@/lib/uuid'

const FORME = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('uuid', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('donne un UUID v4 quand randomUUID existe', () => {
    expect(uuid()).toMatch(FORME)
  })

  it('donne un UUID v4 quand randomUUID manque (page en http)', () => {
    const vrai = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: (t: Uint8Array) => vrai.getRandomValues(t) })
    const a = uuid()
    const b = uuid()
    expect(a).toMatch(FORME)
    expect(b).toMatch(FORME)
    expect(a).not.toBe(b)
  })
})
