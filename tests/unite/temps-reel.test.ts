// Tables écoutées par le canal de la journée (useJournee) : une relecture à chaque changement de l'une d'elles.
import { expect, test, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {}, configurationPresente: true }))

import { tablesJournee } from '@/lib/temps-reel'

test('employé, contrôleuse : ménages, signalements, chambres ET notifications (une chambre réattribuée)', () => {
  // Une ligne passée d'Ana à Marta n'envoie aucun événement à Ana (le temps réel vérifie la nouvelle ligne) ;
  // la notification « La direction a mis votre liste à jour » lui arrive, elle : sa liste est relue.
  expect(tablesJournee(false)).toEqual(['menages', 'signalements', 'chambres', 'notifications'])
})

test('direction : en plus, le journal d’activité', () => {
  expect(tablesJournee(true)).toEqual(['menages', 'signalements', 'chambres', 'notifications', 'activite'])
})
