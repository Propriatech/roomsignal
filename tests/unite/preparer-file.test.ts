import { describe, expect, it } from 'vitest'
import { creerFile, suivreLecture, type Issue } from '@/ecrans/direction/preparer/file'

// Un appel « à la main » : il ne se termine que quand l'essai le décide.
function appelManuel<T>() {
  let finir!: (v: T) => void
  const promesse = new Promise<T>((r) => (finir = r))
  return { promesse, finir }
}

const attendre = () => new Promise((r) => setTimeout(r, 0))

describe('creerFile', () => {
  it('les changements partent un par un, dans l’ordre des clics', async () => {
    const file = creerFile<string>()
    const journal: string[] = []
    const a = appelManuel<Issue>()
    const p1 = file.modifier('j|101', 'x', () => {
      journal.push('101 part')
      return a.promesse
    })
    const p2 = file.modifier('j|102', 'y', async () => {
      journal.push('102 part')
      return 'ok'
    })
    await attendre()
    expect(journal).toEqual(['101 part']) // 102 attend son tour
    expect(file.etat().occupee).toBe(true)
    expect(file.etat().modifications.map((m) => m.cle)).toEqual(['j|101', 'j|102'])
    a.finir('ok')
    expect(await p1).toBe('ok')
    expect(await p2).toBe('ok')
    expect(journal).toEqual(['101 part', '102 part'])
    expect(file.etat()).toEqual({ modifications: [], occupee: false })
  })

  it('un changement dépassé par un plus récent de la même chambre n’est pas envoyé', async () => {
    const file = creerFile<string>()
    const envoyes: string[] = []
    const a = appelManuel<Issue>()
    void file.modifier('j|100', 'bloque', () => a.promesse)
    const p1 = file.modifier('j|101', 'Ana', async () => (envoyes.push('Ana'), 'ok'))
    const p2 = file.modifier('j|101', 'Marta', async () => (envoyes.push('Marta'), 'ok'))
    // Affichage : seule la valeur la plus récente de la 101.
    expect(file.etat().modifications.filter((m) => m.cle === 'j|101').map((m) => m.valeur)).toEqual(['Marta'])
    a.finir('ok')
    expect(await p1).toBe('depasse')
    expect(await p2).toBe('ok')
    expect(envoyes).toEqual(['Marta'])
  })

  it('un changement en échec annule l’envoi cliqué après lui', async () => {
    const file = creerFile<string>()
    const a = appelManuel<Issue>()
    let envoye = false
    void file.modifier('j|104', 'Marta', () => a.promesse)
    const envoi = file.envoyer(async () => {
      envoye = true
      return 3
    })
    a.finir('refuse')
    expect(await envoi).toEqual({ lance: false })
    expect(envoye).toBe(false)
  })

  it('un appel qui lève une erreur compte comme un échec réseau', async () => {
    const file = creerFile<string>()
    const p = file.modifier('j|104', 'Marta', () => Promise.reject(new Error('panne')))
    const envoi = file.envoyer(async () => 1)
    expect(await p).toBe('reseau')
    expect(await envoi).toEqual({ lance: false })
    expect(file.prendreReseau()).toBe(1)
    expect(file.prendreReseau()).toBe(0) // remis à zéro
  })

  it('un envoi après des changements réussis part, avec la valeur de l’appel', async () => {
    const file = creerFile<string>()
    void file.modifier('j|101', 'a', async () => 'ok')
    void file.modifier('j|102', 'b', async () => 'ok')
    expect(await file.envoyer(async () => 2)).toEqual({ lance: true, valeur: 2 })
  })

  it('après un envoi annulé, l’envoi suivant peut partir', async () => {
    const file = creerFile<string>()
    void file.modifier('j|104', 'Marta', async () => 'refuse')
    expect(await file.envoyer(async () => 1)).toEqual({ lance: false })
    expect(await file.envoyer(async () => 1)).toEqual({ lance: true, valeur: 1 })
  })

  it('un échec déjà fini (vu par la direction) avant le clic n’annule pas l’envoi', async () => {
    const file = creerFile<string>()
    await file.modifier('j|104', 'Marta', async () => 'refuse')
    expect(await file.envoyer(async () => 1)).toEqual({ lance: true, valeur: 1 })
  })

  it('« apres » attend les changements cliqués avant lui, sans condition', async () => {
    const file = creerFile<string>()
    const journal: string[] = []
    void file.modifier('j|104', 'Marta', async () => (journal.push('104'), 'refuse'))
    await file.apres(async () => journal.push('annuler'))
    expect(journal).toEqual(['104', 'annuler'])
  })

  it('prévient les abonnés à chaque changement d’état', async () => {
    const file = creerFile<string>()
    let appels = 0
    const fin = file.abonner(() => appels++)
    await file.modifier('j|101', 'a', async () => 'ok')
    expect(appels).toBeGreaterThanOrEqual(2) // ajout, puis fin
    fin()
    const avant = appels
    await file.modifier('j|101', 'b', async () => 'ok')
    expect(appels).toBe(avant)
  })
})

describe('couche « confirmé, en attente de lecture »', () => {
  it('changement confirmé dont la relecture n’est pas encore appliquée : reste affiché, la file est libre, l’envoi part', async () => {
    const file = creerFile<string>()
    const lecture = appelManuel<void>()
    expect(await file.modifier('j|101', 'Marta', async () => ({ lectureAppliquee: lecture.promesse }))).toBe('ok')
    expect(file.etat().occupee).toBe(false)
    expect(file.etat().modifications.map((m) => [m.cle, m.valeur])).toEqual([['j|101', 'Marta']])
    // Le serveur a la bonne valeur : « Envoyer » n'est pas bloqué.
    expect(await file.envoyer(async () => 1)).toEqual({ lance: true, valeur: 1 })
    expect(file.etat().modifications).toHaveLength(1)
    // Une lecture appliquée le montre : la valeur du serveur prend le relais.
    lecture.finir()
    await attendre()
    expect(file.etat().modifications).toEqual([])
  })

  it('un clic plus récent sur la même chambre n’est pas retiré par la lecture du précédent', async () => {
    const file = creerFile<string>()
    const lecture = appelManuel<void>()
    await file.modifier('j|101', 'Marta', async () => ({ lectureAppliquee: lecture.promesse }))
    const bloque = appelManuel<Issue>()
    const p = file.modifier('j|101', 'Elena', () => bloque.promesse)
    lecture.finir()
    await attendre()
    expect(file.etat().modifications.map((m) => m.valeur)).toEqual(['Elena'])
    bloque.finir('ok')
    await p
    expect(file.etat().modifications).toEqual([])
  })

  it('une lecture d’attente qui échoue retire quand même la valeur (pas d’affichage bloqué pour toujours)', async () => {
    const file = creerFile<string>()
    await file.modifier('j|101', 'Marta', async () => ({ lectureAppliquee: Promise.reject(new Error('x')) }))
    await attendre()
    expect(file.etat().modifications).toEqual([])
  })
})

describe('suivreLecture', () => {
  it('relit toutes les `attente` ms jusqu’à une lecture appliquée', async () => {
    let essais = 0
    const relire = async () => ++essais >= 3
    await suivreLecture(relire, () => true, 1)
    expect(essais).toBe(3)
  })

  it('s’arrête dès que l’écran est démonté (une nouvelle visite relit tout avant d’afficher)', async () => {
    let essais = 0
    let monte = true
    const fin = suivreLecture(async () => (++essais, (monte = false), false), () => monte, 1)
    await fin
    expect(essais).toBe(1)
  })
})
