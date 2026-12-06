'use client'
// Tout ce qui entoure chaque page : réglages présents ?, réseau, session, messages.
import { configurationPresente } from '@/lib/supabase'
import { FournisseurReseau } from '@/lib/reseau'
import { FournisseurSession } from '@/lib/session'
import { FournisseurToast } from './Toast'

export default function Fournisseurs({ children }: { children: React.ReactNode }) {
  if (!configurationPresente) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-md rounded-lg bg-blanc p-6 shadow-carte">
          <h1 className="text-lg font-extrabold">Réglages manquants</h1>
          <p className="mt-2 text-encre-2">
            Réglages manquants : l’adresse et la clé publique de Supabase ne sont pas renseignées.
          </p>
        </div>
      </main>
    )
  }
  return (
    <FournisseurReseau>
      <FournisseurSession>
        <FournisseurToast>{children}</FournisseurToast>
      </FournisseurSession>
    </FournisseurReseau>
  )
}
