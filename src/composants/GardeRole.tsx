'use client'
// Garde d'une page : sans session → /connexion ; mauvais rôle → l'écran d'accueil de son rôle.
// Le site est statique : cette vérification se fait dans le navigateur. La vraie protection est dans la base
// (règles de lecture et fonctions SQL), qui refuse tout ce qu'un rôle n'a pas le droit de faire.
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import type { Role } from '@/lib/actions'
import { ACCUEIL, useSession } from '@/lib/session'
import { Chargement } from './ui'

export default function GardeRole({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { personne, chargement } = useSession()
  const router = useRouter()
  const autorise = !!personne && roles.includes(personne.role)

  useEffect(() => {
    if (chargement) return
    if (!personne) router.replace('/connexion')
    else if (!roles.includes(personne.role)) router.replace(ACCUEIL[personne.role])
  }, [chargement, personne, roles, router])

  if (chargement || !autorise) return <Chargement />
  return <>{children}</>
}
