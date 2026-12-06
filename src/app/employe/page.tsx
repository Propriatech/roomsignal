'use client'
// Écran de l'employé : sa liste de chambres du jour (voir src/ecrans/employe/).
import Coquille from '@/composants/Coquille'
import GardeRole from '@/composants/GardeRole'
import EcranEmploye from '@/ecrans/employe/EcranEmploye'
import type { Role } from '@/lib/actions'
import { useSession } from '@/lib/session'

const ROLES: Role[] = ['employe']

export default function Page() {
  return (
    <GardeRole roles={ROLES}>
      <Contenu />
    </GardeRole>
  )
}

function Contenu() {
  const { personne } = useSession()
  return (
    <Coquille titre={`Bonjour ${personne?.prenom ?? ''}`} largeur="etroite">
      <EcranEmploye />
    </Coquille>
  )
}
