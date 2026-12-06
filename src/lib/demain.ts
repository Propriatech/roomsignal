// Liste de demain de l'employé (lecture seule) : lecture et résumé.
//
// La direction peut envoyer la liste de demain la veille au soir. L'employé la CONSULTE ici ; il ne peut
// rien y cocher avant le jour même (la base refuse toute action sur un jour qui n'est pas aujourd'hui).
import { supabase } from './supabase'

export interface LigneDemain {
  id: string
  numero: string
  type: 'depart' | 'recouche'
  type_chambre: string | null
}

/** « 9 chambres : 5 départs, 4 recouches » (accords faits, zéro omis). */
export function resumeDemain(lignes: Pick<LigneDemain, 'type'>[]): string {
  const departs = lignes.filter((l) => l.type === 'depart').length
  const recouches = lignes.length - departs
  const detail = [
    departs > 0 ? `${departs} ${departs === 1 ? 'départ' : 'départs'}` : null,
    recouches > 0 ? `${recouches} ${recouches === 1 ? 'recouche' : 'recouches'}` : null,
  ].filter(Boolean)
  return `${lignes.length} ${lignes.length === 1 ? 'chambre' : 'chambres'} : ${detail.join(', ')}`
}

/** Les chambres de `personneId` pour le jour `demain`, dans l'ordre fixé par l'hôtel. Lève une erreur si la lecture échoue. */
export async function lireDemain(demain: string, personneId: string): Promise<LigneDemain[]> {
  const [m, c, t] = await Promise.all([
    supabase.from('menages_ordonnes').select('id, chambre_id, type, rang').eq('jour', demain).eq('personne_id', personneId).order('rang'),
    supabase.from('chambres').select('id, numero, type_id'),
    supabase.from('types_chambre').select('id, nom'),
  ])
  const erreur = m.error ?? c.error ?? t.error
  if (erreur) throw new Error(erreur.message)
  const types = new Map((t.data ?? []).map((x) => [x.id, x.nom]))
  const chambres = new Map((c.data ?? []).map((x) => [x.id, x]))
  const lignes: LigneDemain[] = []
  for (const l of m.data ?? []) {
    const chambre = l.chambre_id ? chambres.get(l.chambre_id) : undefined
    if (!l.id || !l.type || !chambre) continue
    lignes.push({
      id: l.id,
      numero: chambre.numero,
      type: l.type,
      type_chambre: chambre.type_id ? (types.get(chambre.type_id) ?? null) : null,
    })
  }
  return lignes
}
