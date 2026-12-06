'use client'
// Encadré qui montre UNE SEULE FOIS un code tout juste créé ou changé (nouvelle personne, ou code d'une autre personne).
//
// Le code vit dans src/lib/code-en-attente.ts (mémoire de la page, jamais localStorage, l'adresse ou la console) :
// il survit à un changement d'onglet, et disparaît à « J’ai noté le code », à la déconnexion ou quand la personne
// est désactivée. Le serveur ne garde que son empreinte : il ne pourra plus jamais être relu.
// Son propre code n'est jamais montré ici : la direction le tape elle-même (voir SectionPersonnes).
import { useEffect, useRef, useState } from 'react'
import { Bouton } from '@/composants/ui'
import type { CodeEnAttente } from '@/lib/code-en-attente'
import { codeLisible } from './regles'

export default function CodeUnique({ code, onNote }: { code: CodeEnAttente; onNote(): void }) {
  // Retour de « Copier », dans l'encadré, à côté du bouton.
  const [copie, setCopie] = useState<string | null>(null)
  const cadre = useRef<HTMLDivElement>(null)

  // Le focus va sur l'encadré dès qu'il paraît : un lecteur d'écran le lit en entier.
  useEffect(() => {
    cadre.current?.focus()
  }, [code.code])

  async function copier() {
    try {
      await navigator.clipboard.writeText(code.code)
      setCopie('Code copié.')
    } catch {
      // Presse-papier refusé (navigateur, page non sécurisée) : on le dit, le code reste affiché.
      setCopie('Copie impossible : recopiez le code à la main.')
    }
  }

  return (
    <div
      ref={cadre}
      tabIndex={-1}
      role="region"
      aria-labelledby="code-unique-titre"
      className="mt-4 rounded-md bg-laiton-clair p-4 shadow-[inset_0_0_0_2px_var(--color-laiton)]"
    >
      <p id="code-unique-titre" className="text-md">
        Nouveau code de {code.prenom} :{' '}
        <strong data-code-unique className="text-xl font-extrabold tracking-wide whitespace-nowrap tabular-nums">
          {codeLisible(code.code)}
        </strong>{' '}
        — notez-le, il ne sera plus affiché.
      </p>
      <p className="mt-1 text-sm">
        {code.cas === 'changement'
          ? `Ses appareils ont été déconnectés : ${code.prenom} se reconnecte avec ce nouveau code.`
          : `Donnez-le à ${code.prenom} pour sa première connexion.`}
      </p>
      <p className="mt-1 text-sm font-bold">Ne rechargez pas et ne fermez pas cette page avant de l’avoir noté.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Bouton variante="second" onClick={() => void copier()}>
          Copier
        </Bouton>
        <Bouton onClick={onNote}>J’ai noté le code</Bouton>
      </div>
      <p aria-live="polite" className="mt-2 text-sm font-bold empty:hidden">
        {copie}
      </p>
    </div>
  )
}
