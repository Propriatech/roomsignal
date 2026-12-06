import { describe, expect, it } from 'vitest'
import {
  codeLisible,
  compterParType,
  libelleRole,
  messagePersonnes,
  messagePropreCode,
  nettoyerPrenom,
  texteNombreChambres,
  trierPersonnes,
  validerCode,
  deuxSaisiesValides,
  validerNomType,
  validerPrenom,
} from '@/ecrans/direction/reglages/regles'

describe('prénom', () => {
  it('nettoyerPrenom retire les espaces autour et resserre ceux du milieu', () => {
    expect(nettoyerPrenom('  Marie   Claire  ')).toBe('Marie Claire')
  })
  it('validerPrenom : vide, trop long, correct', () => {
    expect(validerPrenom('   ')).toBe('Indiquez un prénom.')
    expect(validerPrenom('a'.repeat(41))).toBe('Le prénom fait 40 caractères au plus.')
    expect(validerPrenom(` ${'é'.repeat(40)} `)).toBeNull()
    expect(validerPrenom('Zoé')).toBeNull()
  })
})

describe('validerCode', () => {
  it('6 chiffres exactement', () => {
    expect(validerCode('')).toBe('Le code doit faire 6 chiffres.')
    expect(validerCode('12345')).toBe('Le code doit faire 6 chiffres.')
    expect(validerCode('1234567')).toBe('Le code doit faire 6 chiffres.')
    expect(validerCode('12a456')).toBe('Le code doit faire 6 chiffres.')
    expect(validerCode('４８２９１７')).toBe('Le code doit faire 6 chiffres.') // chiffres pleine chasse refusés
  })
  it('suites évidentes refusées avant le serveur', () => {
    for (const c of ['000000', '777777', '123456', '654321', '345678', '987654']) {
      expect(validerCode(c)).toBe('Ce code est trop simple. Évitez 123456 ou 000000.')
    }
  })
  it('code correct', () => {
    expect(validerCode('482917')).toBeNull()
    expect(validerCode('012345')).not.toBeNull() // suite croissante aussi
    expect(validerCode('123457')).toBeNull()
  })
})

describe('affichage', () => {
  it('codeLisible espace les chiffres', () => {
    expect(codeLisible('482917')).toBe('4 8 2 9 1 7')
  })
  it('libelleRole', () => {
    expect(libelleRole('employe')).toBe('Employé')
    expect(libelleRole('controleuse')).toBe('Contrôleuse')
    expect(libelleRole('direction')).toBe('Direction')
  })
  it('texteNombreChambres', () => {
    expect(texteNombreChambres(1)).toBe('1 chambre')
    expect(texteNombreChambres(12)).toBe('12 chambres')
    expect(texteNombreChambres(0)).toBe('0 chambre')
  })
})

describe('compterParType', () => {
  it('ne compte que les chambres actives', () => {
    const n = compterParType([
      { type_id: 'd', active: true },
      { type_id: 'd', active: true },
      { type_id: 'd', active: false },
      { type_id: 's', active: false },
      { type_id: null, active: true },
    ])
    expect(n.get('d')).toBe(2)
    expect(n.get('s')).toBeUndefined()
    expect(n.size).toBe(1)
  })
})

describe('validerNomType', () => {
  it('vide, trop long, correct (après retrait des espaces)', () => {
    expect(validerNomType('  ')).toBe('Donnez un nom au type.')
    expect(validerNomType('x'.repeat(41))).toBe('Le nom du type fait 40 caractères au plus.')
    expect(validerNomType(`  ${'x'.repeat(40)}  `)).toBeNull()
  })
})

describe('trierPersonnes', () => {
  it('rôle (employés, contrôleuses, direction) puis prénom', () => {
    const t = trierPersonnes([
      { id: '1', prenom: 'Zoé', role: 'direction', active: true },
      { id: '2', prenom: 'Marta', role: 'employe', active: true },
      { id: '3', prenom: 'Élodie', role: 'employe', active: true },
      { id: '4', prenom: 'Sofia', role: 'controleuse', active: true },
    ])
    expect(t.map((p) => p.prenom)).toEqual(['Élodie', 'Marta', 'Sofia', 'Zoé'])
  })
})

describe('messagePersonnes', () => {
  it('codes de la fonction traduits', () => {
    expect(messagePersonnes({ ok: false, raison: 'refuse', code: 'code_faible', message: 'x' })).toBe(
      'Ce code est trop simple. Évitez 123456 ou 000000.',
    )
    expect(messagePersonnes({ ok: false, raison: 'refuse', code: 'code_pris', message: 'x' })).toBe(
      'Ce code est déjà utilisé par quelqu’un d’autre.',
    )
    expect(messagePersonnes({ ok: false, raison: 'refuse', code: 'soi_meme', message: 'x' })).toBe(
      'Vous ne pouvez pas désactiver votre propre compte.',
    )
  })
  it('autres cas : message déjà traduit par actions.ts', () => {
    expect(messagePersonnes({ ok: false, raison: 'reseau', message: 'Pas de connexion. Réessayez dans un instant.' })).toBe(
      'Pas de connexion. Réessayez dans un instant.',
    )
  })
})

describe('deuxSaisiesValides (son propre code, tapé deux fois)', () => {
  it('longueur, code trop simple, saisies différentes', () => {
    expect(deuxSaisiesValides('48291', '48291')).toBe('Le code doit faire 6 chiffres.')
    expect(deuxSaisiesValides('123456', '123456')).toBe('Ce code est trop simple. Évitez 123456 ou 000000.')
    expect(deuxSaisiesValides('482917', '482971')).toBe('Les deux codes ne sont pas identiques.')
    expect(deuxSaisiesValides('482917', '')).toBe('Les deux codes ne sont pas identiques.')
  })
  it('deux saisies identiques et correctes', () => {
    expect(deuxSaisiesValides('482917', '482917')).toBeNull()
  })
})

describe('messagePropreCode (la direction change SON code)', () => {
  const SUITE = ' Si le message persiste, essayez de vous connecter avec le nouveau code.'
  it('pas de réponse ou erreur du serveur : le code a peut-être changé, on le dit', () => {
    expect(messagePropreCode({ ok: false, raison: 'reseau', message: 'Pas de connexion. Réessayez dans un instant.' })).toBe(
      'Pas de connexion. Réessayez dans un instant.' + SUITE,
    )
    expect(messagePropreCode({ ok: false, raison: 'refuse', message: 'L’action n’a pas abouti. Réessayez.' })).toBe(
      'L’action n’a pas abouti. Réessayez.' + SUITE,
    )
  })
  it('refus net (code déjà pris, trop simple) : rien n’a changé, message seul', () => {
    expect(messagePropreCode({ ok: false, raison: 'refuse', code: 'code_pris', message: 'x' })).toBe('Ce code est déjà utilisé par quelqu’un d’autre.')
  })
})
