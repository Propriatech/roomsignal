// Lectures « la plus récente gagne », avec une promesse qui dit quand une lecture a VRAIMENT été appliquée.
// Sans React ni réseau : testé seul (tests/unite/lecture-recente.test.ts). Les écrans temps réel s'en servent tous.
//
// Le problème : on relit souvent (chaque changement Realtime, chaque action). Les réponses peuvent arriver
// dans le désordre, et une lecture peut échouer. Deux règles :
//  1. une réponse plus ancienne que celle déjà affichée est jetée (elle montrerait un état dépassé) ;
//  2. `relire()` se résout à vrai seulement quand une lecture LANCÉE APRÈS l'appel a été appliquée
//     (la sienne, ou une plus récente) ; à faux si aucune ne l'a été (toutes ont échoué, ou lecteur arrêté).
// Ainsi, après une action réussie, `await relire()` garantit que l'écran montre l'état d'après l'action.

export interface Lecteur {
  /** Lance une lecture. Vrai quand elle (ou une plus récente) est appliquée ; faux sinon. */
  relire(): Promise<boolean>
  /** Plus rien n'est appliqué ; les attentes en cours se résolvent à faux. */
  arreter(): void
}

export function creerLecteur<T>(lire: () => Promise<T>, appliquer: (donnees: T) => void): Lecteur {
  let lancees = 0 // numéro de la dernière lecture lancée
  let appliquee = 0 // numéro de la lecture affichée
  let arrete = false
  const enCours = new Set<number>()
  const attentes: { numero: number; resoudre(ok: boolean): void }[] = []

  // Après chaque réponse : qui peut-on prévenir ?
  const verifierAttentes = () => {
    for (let i = attentes.length - 1; i >= 0; i--) {
      const a = attentes[i]
      const encorePossible = [...enCours].some((n) => n >= a.numero)
      if (arrete || appliquee >= a.numero) a.resoudre(!arrete)
      else if (!encorePossible) a.resoudre(false) // toutes les lectures assez récentes ont échoué
      else continue
      attentes.splice(i, 1)
    }
  }

  return {
    relire() {
      if (arrete) return Promise.resolve(false)
      const numero = ++lancees
      enCours.add(numero)
      // L'attente est rendue tout de suite : elle peut se résoudre avant la fin de SA lecture
      // (si une lecture plus récente est appliquée d'abord).
      const fin = new Promise<boolean>((resoudre) => attentes.push({ numero, resoudre }))
      lire()
        .then((donnees) => {
          if (!arrete && numero > appliquee) {
            appliquee = numero
            appliquer(donnees)
          }
        })
        .catch(() => {
          // Échec : rien à appliquer ; l'attente se résoudra par une lecture plus récente, ou à faux.
        })
        .finally(() => {
          enCours.delete(numero)
          verifierAttentes()
        })
      return fin
    },
    arreter() {
      arrete = true
      verifierAttentes()
    },
  }
}
