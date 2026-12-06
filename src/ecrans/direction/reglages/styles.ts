// Classes Tailwind répétées dans l'onglet « Réglages ».

/** Carte blanche à fin contour (comme la maquette). */
export const CARTE = 'rounded-md bg-blanc shadow-[inset_0_0_0_1px_var(--color-trait)]'

/** Liste déroulante, même allure qu'un champ. */
export const LISTE =
  'min-h-12 min-w-0 rounded-sm border border-encre-3 bg-blanc px-3 text-md disabled:cursor-not-allowed disabled:opacity-60'

/** Champ de saisie sans libellé visible (libellé en sr-only à côté). */
export const SAISIE = 'min-h-12 min-w-0 rounded-sm border border-encre-3 bg-blanc px-3 text-md disabled:opacity-60'

/** Titre de section (h2). */
export const TITRE = 'flex items-baseline gap-2 text-lg leading-tight font-extrabold'

/** Petit nombre à côté d'un titre. */
export const COMPTE = 'text-sm font-bold text-encre-2 tabular-nums'

/** Aide sous un titre. */
export const AIDE = 'mt-1 max-w-[640px] text-sm text-encre-2'
