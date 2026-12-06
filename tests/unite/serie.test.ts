import { describe, expect, it } from 'vitest'
import { analyserSerie, apercuSerie, texteChambresCreees, type ChampsSerie } from '@/ecrans/direction/reglages/regles'

const AIDE = 'Indiquez combien de chambres et le premier numéro (ou l’étage : au 5e, on commence à 501).'

// Fabrique les champs du formulaire : seuls ceux qui comptent changent d'un essai à l'autre.
const champs = (c: Partial<ChampsSerie>): ChampsSerie => ({ nombre: '', premier: '', etage: '', type: 'Luxe', ...c })
const EXISTANTS = ['101', '102', '103', '201']

describe('apercuSerie : phrases de la maquette', () => {
  it('six chambres, étage donné', () => {
    expect(apercuSerie(champs({ nombre: '6', premier: '501', etage: '5' }), EXISTANTS)).toBe(
      'Cela créera 6 chambres : 501 à 506, type Luxe, 5e étage.',
    )
  })

  it('une seule chambre : singulier, pas de « à »', () => {
    expect(apercuSerie(champs({ nombre: '1', premier: '501', etage: '5' }), EXISTANTS)).toBe(
      'Cela créera 1 chambre : 501, type Luxe, 5e étage.',
    )
  })

  it('sans étage : pas de mention d’étage', () => {
    expect(apercuSerie(champs({ nombre: '2', premier: '701', type: 'Double' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres : 701 à 702, type Double.',
    )
  })

  it('étage 1 et rez-de-chaussée', () => {
    expect(apercuSerie(champs({ nombre: '2', premier: '110', etage: '1' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres : 110 à 111, type Luxe, 1er étage.',
    )
    expect(apercuSerie(champs({ nombre: '2', premier: '1', etage: '0' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres : 1 à 2, type Luxe, rez-de-chaussée.',
    )
  })

  it('étage seul : on commence à étage × 100 + 1', () => {
    expect(apercuSerie(champs({ nombre: '6', etage: '5' }), EXISTANTS)).toBe(
      'Cela créera 6 chambres : 501 à 506, type Luxe, 5e étage.',
    )
    expect(analyserSerie(champs({ nombre: '6', etage: '5' }), EXISTANTS).demande).toEqual({ nombre: 6, premier: 501, etage: 5 })
  })

  it('numéros déjà pris : comptés et ignorés (pluriel et singulier)', () => {
    expect(apercuSerie(champs({ nombre: '5', premier: '101', etage: '1' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres : 104 à 105, type Luxe, 1er étage. 3 numéros existent déjà et seront ignorés.',
    )
    expect(apercuSerie(champs({ nombre: '3', premier: '201', etage: '2' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres : 202 à 203, type Luxe, 2e étage. 1 numéro existe déjà et sera ignoré.',
    )
  })

  it('numéros neufs avec un trou : « entre … et … » (pas « 101 à 105 » pour 4 chambres)', () => {
    expect(apercuSerie(champs({ nombre: '5', premier: '101', etage: '1' }), ['103'])).toBe(
      'Cela créera 4 chambres entre 101 et 105, type Luxe, 1er étage. 1 numéro existe déjà et sera ignoré.',
    )
    expect(apercuSerie(champs({ nombre: '3', premier: '200', etage: '2' }), EXISTANTS)).toBe(
      'Cela créera 2 chambres entre 200 et 202, type Luxe, 2e étage. 1 numéro existe déjà et sera ignoré.',
    )
  })

  it('toutes existent déjà : rien à créer, bouton désactivé', () => {
    const a = analyserSerie(champs({ nombre: '3', premier: '101' }), EXISTANTS)
    expect(a.texte).toBe('Ces chambres existent déjà.')
    expect(a.demande).toBeNull()
  })

  it('zéros devant le premier numéro : retirés (« 0104 » → 104)', () => {
    const a = analyserSerie(champs({ nombre: '2', premier: '0104' }), EXISTANTS)
    expect(a.texte).toBe('Cela créera 2 chambres : 104 à 105, type Luxe.')
    expect(a.demande).toEqual({ nombre: 2, premier: 104, etage: null })
  })

  it('espaces autour des nombres tolérés', () => {
    expect(analyserSerie(champs({ nombre: ' 6 ', premier: ' 501 ', etage: ' 5 ' }), []).demande).toEqual({
      nombre: 6,
      premier: 501,
      etage: 5,
    })
  })
})

describe('apercuSerie : saisie incomplète ou fausse', () => {
  const refuse = (c: Partial<ChampsSerie>, texte: string) => {
    const a = analyserSerie(champs(c), EXISTANTS)
    expect(a.texte).toBe(texte)
    expect(a.demande).toBeNull()
  }

  it('vide, ou sans premier numéro ni étage : l’aide', () => {
    refuse({}, AIDE)
    refuse({ nombre: '6' }, AIDE)
    refuse({ premier: '501' }, AIDE)
    refuse({ etage: '5' }, AIDE)
  })

  it('nombre de chambres hors 1..200', () => {
    refuse({ nombre: '0', premier: '501' }, 'Entre 1 et 200 chambres à la fois.')
    refuse({ nombre: '201', premier: '501' }, 'Entre 1 et 200 chambres à la fois.')
    refuse({ nombre: '500', premier: '1' }, 'Entre 1 et 200 chambres à la fois.')
  })

  it('premier numéro 0 (ou étage seul négatif)', () => {
    refuse({ nombre: '2', premier: '0' }, 'Le premier numéro doit être au moins 1.')
    refuse({ nombre: '2', premier: '000' }, 'Le premier numéro doit être au moins 1.')
    refuse({ nombre: '2', etage: '-1' }, 'Le premier numéro doit être au moins 1.')
  })

  it('dernier numéro au-delà de 9999', () => {
    refuse({ nombre: '3', premier: '9998' }, 'Le dernier numéro ne peut pas dépasser 9999.')
    refuse({ nombre: '1', premier: '99999999999999999999' }, 'Le dernier numéro ne peut pas dépasser 9999.')
    expect(analyserSerie(champs({ nombre: '2', premier: '9998' }), []).demande).toEqual({ nombre: 2, premier: 9998, etage: null })
  })

  it('étage hors -5..200', () => {
    refuse({ nombre: '1', premier: '1', etage: '201' }, 'L’étage va de -5 à 200.')
    refuse({ nombre: '1', premier: '1', etage: '-6' }, 'L’étage va de -5 à 200.')
    expect(analyserSerie(champs({ nombre: '1', premier: '1', etage: '-5' }), []).demande).toEqual({ nombre: 1, premier: 1, etage: -5 })
  })

  it('autre chose que des chiffres', () => {
    refuse({ nombre: 'six', premier: '501' }, 'Combien de chambres : écrivez seulement des chiffres.')
    refuse({ nombre: '2.5', premier: '501' }, 'Combien de chambres : écrivez seulement des chiffres.')
    refuse({ nombre: '2', premier: '-501' }, 'Premier numéro : écrivez seulement des chiffres.')
    refuse({ nombre: '2', premier: 'A1' }, 'Premier numéro : écrivez seulement des chiffres.')
    refuse({ nombre: '2', premier: '501', etage: 'cinq' }, 'Étage : écrivez seulement des chiffres.')
  })

  it('aucun type de chambre', () => {
    refuse({ nombre: '2', premier: '501', type: null }, 'Ajoutez d’abord un type de chambre (plus bas).')
  })
})

describe('texteChambresCreees : message après la création', () => {
  it('pluriel, singulier et zéro', () => {
    expect(texteChambresCreees(6)).toBe('6 chambres créées. Elles apparaissent dans « Préparer la journée ».')
    expect(texteChambresCreees(1)).toBe('1 chambre créée. Elle apparaît dans « Préparer la journée ».')
    expect(texteChambresCreees(0)).toBe('Aucune chambre créée : ces numéros existent déjà.')
  })
})
