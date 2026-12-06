// Numéros et étages des chambres : ordre naturel, nom d'un étage, groupes par étage.
// Communs à la contrôleuse, à « Préparer la journée » et aux Réglages. Sans React ni réseau : tests/unite/controle.test.ts.

// « numeric » : les suites de chiffres se comparent comme des nombres (9 < 10 < 101), les chiffres avant les lettres.
const collateur = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' })

/** Ordre naturel des numéros de chambre : '9' < '10' < '101' < 'A1'. */
export function comparerNumeros(a: string, b: string): number {
  // Départage par simple comparaison de texte : deux numéros différents ne sont jamais « égaux ».
  return collateur.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0)
}

/**
 * « Rez-de-chaussée », « 1er étage », « 2e étage »… ; sous le rez-de-chaussée « Sous-sol 1 », « Sous-sol 2 »…
 * (la base accepte les étages -5 à 200) ; null (pas d'étage) → « Autres ».
 */
export function nomEtage(etage: number | null): string {
  if (etage === null) return 'Autres'
  if (etage === 0) return 'Rez-de-chaussée'
  if (etage < 0) return `Sous-sol ${-etage}`
  return etage === 1 ? '1er étage' : `${etage}e étage`
}

export interface GroupeEtage<T> {
  etage: number | null
  /** null quand il n'y a qu'un seul groupe : un hôtel sans étages n'a pas de titre. */
  titre: string | null
  cases: T[]
}

/**
 * Range des chambres par étage, du plus bas au plus haut, les chambres sans étage en dernier (« Autres »).
 * Dans un groupe : ordre naturel des numéros.
 */
export function grouperParEtage<T extends { numero: string; etage: number | null }>(cases: T[]): GroupeEtage<T>[] {
  const parEtage = new Map<number | null, T[]>()
  for (const c of cases) parEtage.set(c.etage, [...(parEtage.get(c.etage) ?? []), c])
  const etages = [...parEtage.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : a - b))
  const seul = etages.length === 1
  return etages.map((etage) => ({
    etage,
    titre: seul ? null : nomEtage(etage),
    cases: [...(parEtage.get(etage) ?? [])].sort((a, b) => comparerNumeros(a.numero, b.numero)),
  }))
}
