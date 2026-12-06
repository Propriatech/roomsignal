'use client'
// Petite ligne « Pas de connexion » d'une section : ses boutons d'action sont désactivés en même temps (Bouton `action`).
import { useReseau } from '@/lib/reseau'

export default function HorsLigne() {
  const { enLigne } = useReseau()
  if (enLigne) return null
  return <p className="mt-2 text-sm font-bold text-rouge">Pas de connexion : changements impossibles pour l’instant.</p>
}
