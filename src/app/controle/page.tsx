'use client'
// Écran de contrôle : la contrôleuse, et la direction depuis son menu (voir src/ecrans/controle/).
import Coquille from '@/composants/Coquille'
import GardeRole from '@/composants/GardeRole'
import EcranControle from '@/ecrans/controle/EcranControle'
import type { Role } from '@/lib/actions'

const ROLES: Role[] = ['controleuse', 'direction']

export default function Page() {
  return (
    <GardeRole roles={ROLES}>
      <Coquille titre="Contrôle" largeur="large">
        <EcranControle />
      </Coquille>
    </GardeRole>
  )
}
