import { describe, expect, it } from 'vitest'
import { avecDelai, creerExecuteur, type OptionsExecuteur } from '@/lib/actions-ecran'
import type { Resultat } from '@/lib/actions'

const ok: Resultat<null> = { ok: true, donnees: null }
const reseau: Resultat<null> = { ok: false, raison: 'reseau', message: 'Pas de connexion. Réessayez dans un instant.' }
const refuse: Resultat<null> = { ok: false, raison: 'refuse', message: 'Cette chambre n’est pas terminée.' }
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms))

// Banc d'essai : on note ce que l'exécuteur fait (optimistes posés/retirés, messages, relectures).
function banc(lectures: (() => Promise<boolean>)[], options: Partial<OptionsExecuteur> = {}) {
  const journal: string[] = []
  const optimistes = new Map<string, number>()
  let monte = true
  let n = 0
  const executer = creerExecuteur({
    recharger: () => {
      journal.push('relecture')
      const l = lectures[Math.min(n++, lectures.length - 1)]
      return l()
    },
    poser: (id, numero) => {
      optimistes.set(id, numero)
      journal.push(`poser ${id}`)
    },
    retirer: (id, numero) => {
      if (optimistes.get(id) === numero) optimistes.delete(id)
      journal.push(`retirer ${id}`)
    },
    afficher: (m) => journal.push(`message ${m}`),
    setOccupe: (o) => journal.push(o ? 'occupé' : 'libre'),
    estMonte: () => monte,
    delais: { antiDouble: 0, nouvelEssai: 5, lectureMax: 30 },
    ...options,
  })
  return { executer, journal, optimistes, demonter: () => (monte = false) }
}

describe('avecDelai', () => {
  it('rend la réponse si elle arrive à temps', async () => {
    expect(await avecDelai(Promise.resolve(true), 50)).toBe(true)
  })
  it('une lecture qui ne répond jamais vaut « échec » après le délai', async () => {
    expect(await avecDelai(new Promise<boolean>(() => {}), 20)).toBe(false)
  })
})

describe('creerExecuteur', () => {
  it('action réussie et relecture appliquée : l’optimiste est retiré après la relecture', async () => {
    const b = banc([async () => true])
    expect(await b.executer('m1', {}, async () => ok)).toBe(true)
    expect(b.journal).toEqual(['occupé', 'poser m1', 'relecture', 'retirer m1', 'libre'])
    expect(b.optimistes.size).toBe(0)
  })

  it('relecture en échec : l’optimiste reste, puis la relecture est retentée jusqu’à réussir', async () => {
    const b = banc([async () => false, async () => false, async () => true])
    await b.executer('m1', {}, async () => ok)
    expect(b.optimistes.has('m1')).toBe(true) // pas de retour en arrière visible
    await tick(40)
    expect(b.optimistes.has('m1')).toBe(false)
    expect(b.journal.filter((x) => x === 'relecture')).toHaveLength(3)
  })

  it('relecture qui ne répond jamais : traitée comme un échec après le délai, le pied est libéré', async () => {
    const b = banc([() => new Promise<boolean>(() => {})], { delais: { antiDouble: 0, nouvelEssai: 1000, lectureMax: 20 } })
    const debut = Date.now()
    expect(await b.executer('m1', {}, async () => ok)).toBe(true)
    expect(Date.now() - debut).toBeLessThan(500)
    expect(b.journal).toContain('libre')
    expect(b.optimistes.has('m1')).toBe(true)
    b.demonter()
  })

  it('les relectures retentées s’arrêtent au démontage', async () => {
    const b = banc([async () => false])
    await b.executer('m1', {}, async () => ok)
    b.demonter()
    await tick(30)
    const avant = b.journal.filter((x) => x === 'relecture').length
    await tick(30)
    expect(b.journal.filter((x) => x === 'relecture').length).toBe(avant)
  })

  it('échec réseau : retour arrière immédiat, message, pas de relecture, rien renvoyé', async () => {
    const b = banc([async () => true])
    let appels = 0
    expect(await b.executer('m1', {}, async () => (appels++, reseau))).toBe(false)
    expect(b.journal).toEqual(['occupé', 'poser m1', 'retirer m1', `message ${reseau.message}`, 'libre'])
    await tick(20)
    expect(appels).toBe(1)
  })

  it('refus : retour arrière, message du serveur, relecture', async () => {
    const b = banc([async () => true])
    await b.executer('m1', {}, async () => refuse)
    expect(b.journal.slice(0, 5)).toEqual(['occupé', 'poser m1', 'retirer m1', `message ${refuse.message}`, 'relecture'])
  })

  it('session perdue : pas de message (le fournisseur de session s’en charge)', async () => {
    const b = banc([async () => true])
    await b.executer('m1', {}, async () => ({ ok: false, raison: 'session', message: 'x' }))
    expect(b.journal.some((x) => x.startsWith('message'))).toBe(false)
  })

  it('verrou : un second appel pendant le premier est ignoré (double appui)', async () => {
    const b = banc([async () => true])
    let appels = 0
    const lent = () => new Promise<Resultat<null>>((r) => setTimeout(() => (appels++, r(ok)), 10))
    const [a, c] = await Promise.all([b.executer('m1', {}, lent), b.executer('m2', {}, lent)])
    expect([a, c]).toEqual([true, false])
    expect(appels).toBe(1)
    expect(b.journal).not.toContain('poser m2')
  })

  it('« patienter » : le second appel attend la fin du premier au lieu d’être ignoré', async () => {
    const b = banc([async () => true])
    const lent = () => new Promise<Resultat<null>>((r) => setTimeout(() => r(ok), 10))
    const [a, c] = await Promise.all([b.executer('m1', {}, lent), b.executer('m2', {}, lent, true)])
    expect([a, c]).toEqual([true, true])
    expect(b.journal.indexOf('poser m2')).toBeGreaterThan(b.journal.indexOf('retirer m1'))
  })

  it('anti double appui : le verrou est tenu au moins le temps donné', async () => {
    const b = banc([async () => true], { delais: { antiDouble: 60, nouvelEssai: 5, lectureMax: 30 } })
    const debut = Date.now()
    await b.executer('m1', {}, async () => ok)
    expect(Date.now() - debut).toBeGreaterThanOrEqual(55)
  })
})
