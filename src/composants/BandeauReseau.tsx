'use client'
// Bandeau « Pas de connexion », visible seulement quand le réseau manque.
import { useReseau } from '@/lib/reseau'

export default function BandeauReseau() {
  const { enLigne } = useReseau()
  return (
    <div role="status" aria-live="polite">
      {!enLigne && (
        <p className="bg-rouge px-4 py-2.5 text-center text-sm font-bold text-white">
          Pas de connexion. Les actions reprendront dès le retour du réseau.
        </p>
      )}
    </div>
  )
}
