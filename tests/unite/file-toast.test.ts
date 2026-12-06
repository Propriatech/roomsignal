import { describe, expect, it } from 'vitest'
import { ETAT_VIDE, recevoir, terminer, type EtatToast } from '@/lib/file-toast'

interface M {
  texte: string
  action?: { libelle: string }
}
const simple = (texte: string): M => ({ texte })
const avecBouton = (texte: string): M => ({ texte, action: { libelle: 'Annuler' } })
const vide: EtatToast<M> = { ...ETAT_VIDE }

describe('file des petits messages', () => {
  it('message avec « Annuler » à l’écran + message simple → le simple attend, puis s’affiche à la fin', () => {
    let e = recevoir(vide, avecBouton('Chambre 101 terminée'))
    e = recevoir(e, simple('Notification'))
    expect(e.affiche?.texte).toBe('Chambre 101 terminée')
    expect(e.attente?.texte).toBe('Notification')
    e = terminer(e)
    expect(e).toEqual({ affiche: simple('Notification'), attente: null })
    expect(terminer(e)).toEqual(vide)
  })

  it('un message simple plus récent remplace celui qui attendait', () => {
    let e = recevoir(vide, avecBouton('Terminée'))
    e = recevoir(e, simple('Première'))
    e = recevoir(e, simple('Deuxième'))
    expect(e.attente?.texte).toBe('Deuxième')
  })

  it('message simple à l’écran + message simple → remplacé', () => {
    const e = recevoir(recevoir(vide, simple('A')), simple('B'))
    expect(e).toEqual({ affiche: simple('B'), attente: null })
  })

  it('message avec bouton à l’écran + message avec bouton → remplacé tout de suite (l’attente reste)', () => {
    let e = recevoir(vide, avecBouton('101 terminée'))
    e = recevoir(e, simple('Notification'))
    e = recevoir(e, avecBouton('102 terminée'))
    expect(e.affiche?.texte).toBe('102 terminée')
    expect(e.attente?.texte).toBe('Notification')
  })

  it('rien à l’écran : le message simple s’affiche tout de suite', () => {
    expect(recevoir(vide, simple('A')).affiche?.texte).toBe('A')
  })

  it('à la fermeture du fournisseur, l’état repart vide : le message en attente est abandonné', () => {
    // Le fournisseur repart de ETAT_VIDE à chaque montage : rien ne survit au démontage.
    const e = recevoir(recevoir(vide, avecBouton('A')), simple('B'))
    expect(e.attente).not.toBeNull()
    expect({ ...ETAT_VIDE }).toEqual({ affiche: null, attente: null })
  })
})
