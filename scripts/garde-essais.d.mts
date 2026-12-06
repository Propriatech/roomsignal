export const RACINE: string
export const NOM_HOTEL_ESSAIS: string
export const NOM_HOTEL_DEMO: string
export const MESSAGE_PROJET: string
export const MESSAGE_ENV_ABSENT: string
export const MESSAGE_LOCAL_INTROUVABLE: string
export function fichierEnvEssais(options?: {
  env?: Record<string, string | undefined>
  racine?: string
  existe?: (chemin: string) => boolean
  lire?: (chemin: string, encodage: 'utf8') => string | Buffer
}): string
export function resoudreEnvEssais(options?: {
  env?: Record<string, string | undefined>
  racine?: string
  existe?: (chemin: string) => boolean
  lire?: (chemin: string, encodage: 'utf8') => string | Buffer
}): string
export function chargerEnvEssais(): string
export function projetEssaiConfirme(env?: Record<string, string | undefined>): boolean
export function decisionEffacement(etat: { nbPersonnes: number; nomHotel: string | null | undefined }): {
  effacable: boolean
  raison: string
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function verifierBaseEffacable(admin: any): Promise<{ effacable: boolean; raison: string }>
