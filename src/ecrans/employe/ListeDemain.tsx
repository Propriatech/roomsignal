'use client'
// Liste de demain de l'employé, en lecture seule, repliée sous la liste du jour.
// Elle n'apparaît que si la direction a déjà envoyé la journée de demain et que l'employé y a des chambres.
// Relue à l'ouverture de l'écran, quand l'application revient au premier plan, et à chaque changement des ménages.
import { useEffect, useState } from 'react'
import { lireDemain, resumeDemain, type LigneDemain } from '@/lib/demain'
import { dateLongue, decaler } from '@/lib/jour'
import { supabase } from '@/lib/supabase'

export default function ListeDemain({ jour, personneId }: { jour: string; personneId: string }) {
  const demain = decaler(jour, 1)
  const [lignes, setLignes] = useState<LigneDemain[]>([])

  useEffect(() => {
    let actif = true
    let attente: ReturnType<typeof setTimeout> | undefined
    const lire = () => {
      // Lecture en échec : on garde ce qui est affiché, le prochain changement relira.
      lireDemain(demain, personneId).then(
        (l) => {
          if (actif) setLignes(l)
        },
        () => {},
      )
    }
    const planifier = () => {
      clearTimeout(attente)
      attente = setTimeout(lire, 300)
    }
    const retour = () => {
      if (document.visibilityState === 'visible') planifier()
    }
    setLignes([])
    lire()
    const canal = supabase
      .channel(`demain-${demain}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'menages' }, planifier)
      .subscribe()
    document.addEventListener('visibilitychange', retour)
    return () => {
      actif = false
      clearTimeout(attente)
      document.removeEventListener('visibilitychange', retour)
      void supabase.removeChannel(canal)
    }
  }, [demain, personneId])

  if (lignes.length === 0) return null

  return (
    <details className="mt-6 rounded-md bg-blanc p-[18px] shadow-[inset_0_0_0_1px_var(--color-trait)]">
      <summary className="min-h-11 cursor-pointer content-center text-md font-bold">
        Demain <span className="font-semibold text-encre-2">· {resumeDemain(lignes)}</span>
      </summary>
      <p className="mt-1 text-sm text-encre-2">
        {dateLongue(demain)}. Pour information : vous pourrez cocher ces chambres demain.
      </p>
      <ol className="mt-3 grid gap-2">
        {lignes.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-md">
            <strong>Chambre {l.numero}</strong>
            <span className="text-sm font-bold text-encre-2 uppercase">{l.type === 'depart' ? 'Départ' : 'Recouche'}</span>
            {l.type_chambre && <span className="text-sm text-encre-2">{l.type_chambre}</span>}
          </li>
        ))}
      </ol>
    </details>
  )
}
