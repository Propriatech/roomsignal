// Étiquette « porte-clés » : le numéro de la chambre, coloré selon son état (charte : couleur = état).
// La forme (bout arrondi percé d'un trou) est dessinée en CSS, classe `.etiquette` de globals.css.

export type EtatEtiquette = 'afaire' | 'termine' | 'controle' | 'libre'

export interface PropsEtiquette {
  numero: string
  etat: EtatEtiquette
  taille?: 'petite' | 'normale' | 'grande'
}

/** Décorative pour les lecteurs d'écran : le texte de la ligne (« Chambre 110 ») porte l'information. */
export default function Etiquette({ numero, etat, taille = 'normale' }: PropsEtiquette) {
  return (
    <span aria-hidden="true" className={`etiquette etiquette-${etat} etiquette-${taille}`}>
      {numero}
    </span>
  )
}
