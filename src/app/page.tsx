'use client'
// Aiguillage : pas de session → /connexion ; sinon l'écran d'accueil du rôle.
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { Chargement } from '@/composants/ui'
import { ACCUEIL, useSession } from '@/lib/session'

export default function Accueil() {
  const { personne, chargement } = useSession()
  const router = useRouter()

  useEffect(() => {
    if (chargement) return
    router.replace(personne ? ACCUEIL[personne.role] : '/connexion')
  }, [chargement, personne, router])

  return <Chargement />
}
