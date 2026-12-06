// Petits outils de texte communs à tous les écrans. Sans React ni réseau.

/** « 0 signalement », « 1 départ », « 2 départs » (en français, 0 prend le singulier). */
export const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`
