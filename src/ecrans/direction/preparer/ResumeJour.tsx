'use client'
// Colonne de côté de « Préparer la journée » (ordinateur seulement) : compteurs du jour et répartition par personne,
// calculés sur ce qui est affiché, brouillon compris.
import { pluriel } from '@/lib/texte'
import type { Resume } from './regles'

export default function ResumeJour({ resume, titre }: { resume: Resume; /** « Aujourd’hui » ou la date du jour préparé. */ titre: string }) {
  const compteurs = [
    { n: resume.departs, texte: resume.departs > 1 ? 'départs' : 'départ' },
    { n: resume.recouches, texte: resume.recouches > 1 ? 'recouches' : 'recouche' },
    { n: resume.sans, texte: 'sans ménage' },
  ]
  return (
    <aside
      aria-label="Résumé de la journée"
      className="hidden min-w-0 self-start rounded-lg bg-blanc p-5 shadow-[inset_0_0_0_1px_var(--color-trait)] lg:sticky lg:top-4 lg:block"
    >
      <section aria-labelledby="titre-resume">
        <h3 id="titre-resume" className="text-md font-extrabold">
          {titre}
        </h3>
        <ul className="mt-3 grid grid-cols-3 gap-2">
          {compteurs.map((c) => (
            <li key={c.texte} className="flex flex-col gap-0.5 rounded-md bg-fond p-2.5">
              <b className="text-xl leading-none font-extrabold tabular-nums">{c.n}</b>
              <span className="text-sm text-encre-2">{c.texte}</span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="titre-repartition" className="mt-7">
        <h3 id="titre-repartition" className="text-md font-extrabold">
          Répartition
        </h3>
        {resume.parPersonne.length === 0 ? (
          <p className="mt-2 text-sm text-encre-2">Aucune chambre attribuée.</p>
        ) : (
          <ul className="mt-3 grid gap-3">
            {resume.parPersonne.map((p) => (
              <li key={p.prenom} className="flex justify-between gap-3 text-sm">
                <strong>{p.prenom}</strong>
                <span className="text-encre-2">
                  {pluriel(p.chambres, 'chambre', 'chambres')}, dont {pluriel(p.departs, 'départ', 'départs')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-7 text-sm text-encre-2">La répartition d’hier est reprise au départ.</p>
    </aside>
  )
}
