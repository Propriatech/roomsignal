import { describe, expect, it } from 'vitest'
import { creerLecteur } from '@/lib/lecture-recente'

// Lecture contrôlée à la main : chaque appel de `lire` crée une réponse qu'on fait réussir ou échouer quand on veut.
function banc() {
  const reponses: { reussir(v: string): void; echouer(): void }[] = []
  const appliquees: string[] = []
  const lecteur = creerLecteur(
    () =>
      new Promise<string>((reussir, echouer) => {
        reponses.push({ reussir, echouer: () => echouer(new Error('réseau')) })
      }),
    (v) => appliquees.push(v),
  )
  return { lecteur, reponses, appliquees }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('creerLecteur', () => {
  it('une lecture seule : appliquée, relire() vaut vrai', async () => {
    const { lecteur, reponses, appliquees } = banc()
    const p = lecteur.relire()
    reponses[0].reussir('A')
    expect(await p).toBe(true)
    expect(appliquees).toEqual(['A'])
  })

  it('lecture dépassée : l’ancienne réponse arrivée après la nouvelle est jetée, les deux attentes valent vrai', async () => {
    const { lecteur, reponses, appliquees } = banc()
    const p1 = lecteur.relire()
    const p2 = lecteur.relire()
    reponses[1].reussir('récente')
    expect(await p1).toBe(true) // une lecture lancée après l'appel 1 est appliquée
    reponses[0].reussir('ancienne')
    expect(await p2).toBe(true)
    expect(appliquees).toEqual(['récente'])
  })

  it('l’ancienne lecture appliquée ne suffit pas à une attente plus récente', async () => {
    const { lecteur, reponses, appliquees } = banc()
    lecteur.relire()
    const p2 = lecteur.relire()
    let fini = false
    void p2.then(() => (fini = true))
    reponses[0].reussir('ancienne')
    await tick()
    expect(appliquees).toEqual(['ancienne'])
    expect(fini).toBe(false) // la lecture 2 n'est pas encore appliquée
    reponses[1].reussir('récente')
    expect(await p2).toBe(true)
    expect(appliquees).toEqual(['ancienne', 'récente'])
  })

  it('lecture en échec sans lecture plus récente : relire() vaut faux, rien d’appliqué', async () => {
    const { lecteur, reponses, appliquees } = banc()
    const p = lecteur.relire()
    reponses[0].echouer()
    expect(await p).toBe(false)
    expect(appliquees).toEqual([])
  })

  it('lecture en échec mais une plus récente réussit : vrai', async () => {
    const { lecteur, reponses } = banc()
    const p1 = lecteur.relire()
    const p2 = lecteur.relire()
    reponses[0].echouer()
    await tick()
    reponses[1].reussir('B')
    expect(await p1).toBe(true)
    expect(await p2).toBe(true)
  })

  it('deux appels qui se chevauchent, la plus récente échoue : l’ancienne attente vaut vrai, la récente faux', async () => {
    const { lecteur, reponses, appliquees } = banc()
    const p1 = lecteur.relire()
    const p2 = lecteur.relire()
    reponses[0].reussir('A')
    expect(await p1).toBe(true)
    reponses[1].echouer()
    expect(await p2).toBe(false)
    expect(appliquees).toEqual(['A'])
  })

  it('arrêté : plus rien d’appliqué, les attentes valent faux', async () => {
    const { lecteur, reponses, appliquees } = banc()
    const p = lecteur.relire()
    lecteur.arreter()
    reponses[0].reussir('trop tard')
    expect(await p).toBe(false)
    expect(appliquees).toEqual([])
    expect(await lecteur.relire()).toBe(false)
  })
})
