// Fuseau de l'hôtel (reglages.fuseau), lu une seule fois par page puis gardé en mémoire.
// Il ne change pratiquement jamais : inutile de le redemander à chaque relecture de la cloche.
// Une lecture en échec n'est pas gardée : la suivante réessaie.
import { FUSEAU_PAR_DEFAUT } from './jour'
import { supabase } from './supabase'

let enCours: Promise<string> | null = null

export function fuseauHotel(): Promise<string> {
  if (!enCours) {
    enCours = (async () => {
      const r = await supabase.from('reglages').select('fuseau').maybeSingle()
      if (r.error) throw new Error(r.error.message)
      return r.data?.fuseau ?? FUSEAU_PAR_DEFAUT
    })()
    enCours.catch(() => {
      enCours = null
    })
  }
  return enCours
}
