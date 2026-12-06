import { describe, expect, it } from 'vitest'
import { aAnnoncer, libelleHeure, nomAccessible, texteAnnonce, texteBadge } from '@/lib/cloche'

const F = 'Europe/Zurich'
// 2 décembre 2026, 15 h 00 à Zurich (UTC+1).
const MAINTENANT = new Date('2026-12-02T14:00:00Z')

describe('texteBadge', () => {
  it('rien à 0', () => expect(texteBadge(0)).toBeNull())
  it('le nombre de 1 à 9', () => {
    expect(texteBadge(1)).toBe('1')
    expect(texteBadge(9)).toBe('9')
  })
  it('« 9+ » au-delà', () => {
    expect(texteBadge(10)).toBe('9+')
    expect(texteBadge(31)).toBe('9+')
  })
})

describe('nomAccessible', () => {
  it('pendant le premier chargement : « Notifications » seul (on ne sait pas encore)', () =>
    expect(nomAccessible(0, true)).toBe('Notifications'))
  it('aucune', () => expect(nomAccessible(0)).toBe('Notifications, aucune nouvelle'))
  it('singulier', () => expect(nomAccessible(1)).toBe('Notifications, 1 non lue'))
  it('pluriel, nombre exact même au-delà de 9', () => {
    expect(nomAccessible(3)).toBe('Notifications, 3 non lues')
    expect(nomAccessible(12)).toBe('Notifications, 12 non lues')
  })
})

describe('libelleHeure (fuseau de l’hôtel)', () => {
  it('aujourd’hui : l’heure seule', () => {
    expect(libelleHeure('2026-12-02T09:05:00Z', F, MAINTENANT)).toBe('10 h 05')
  })
  it('juste après minuit, heure de l’hôtel, c’est déjà aujourd’hui', () => {
    expect(libelleHeure('2026-12-01T23:30:00Z', F, MAINTENANT)).toBe('0 h 30')
  })
  it('hier : « hier 18 h 05 »', () => {
    expect(libelleHeure('2026-12-01T17:05:00Z', F, MAINTENANT)).toBe('hier 18 h 05')
  })
  it('plus ancien : jour/mois puis heure', () => {
    expect(libelleHeure('2026-11-29T17:05:00Z', F, MAINTENANT)).toBe('29/11 18 h 05')
  })
})

describe('aAnnoncer : quelles notifications méritent un message', () => {
  const n = (id: string, lue = false) => ({ id, lue })
  it('première lecture : rien (ce qui était déjà là au chargement ne s’annonce pas)', () => {
    expect(aAnnoncer(null, [n('a'), n('b')])).toEqual([])
  })
  it('seulement les id absents de la lecture précédente', () => {
    expect(aAnnoncer(new Set(['a']), [n('c'), n('b'), n('a')]).map((x) => x.id)).toEqual(['c', 'b'])
  })
  it('une notification déjà lue (lue ailleurs) ne s’annonce pas', () => {
    expect(aAnnoncer(new Set(['a']), [n('b', true), n('a')])).toEqual([])
  })
  it('relire sans nouveauté : rien, même si une ancienne a disparu', () => {
    expect(aAnnoncer(new Set(['a', 'b']), [n('a')])).toEqual([])
  })
})

describe('texteAnnonce : texte du petit message', () => {
  const t = (texte: string) => ({ texte })
  it('une seule : son texte', () => expect(texteAnnonce([t('A')])).toBe('A'))
  it('deux : la plus récente « (+1 autre) »', () => expect(texteAnnonce([t('B'), t('A')])).toBe('B (+1 autre)'))
  it('trois : « (+2 autres) »', () => expect(texteAnnonce([t('C'), t('B'), t('A')])).toBe('C (+2 autres)'))
  it('aucune : null', () => expect(texteAnnonce([])).toBeNull())
})
