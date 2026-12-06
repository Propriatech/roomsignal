import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from './types'

let client: SupabaseClient<Database> | null = null

/** Vrai quand l'adresse et la clé publique de Supabase sont renseignées (sinon le site affiche un message). */
export const configurationPresente = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
)

function creer(): SupabaseClient<Database> {
  // Les variables sont lues à l'usage : la construction du site fonctionne sans elles.
  // Marqueurs sans valeur réelle si elles manquent (l'appel réseau échouera alors, sans danger).
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost.invalid'
  const cle = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'cle-absente'
  return createClient<Database>(url, cle)
}

/** Client Supabase unique, créé au premier accès. */
export const supabase: SupabaseClient<Database> = new Proxy({} as SupabaseClient<Database>, {
  get(_cible, propriete) {
    client ??= creer()
    const valeur = Reflect.get(client, propriete)
    return typeof valeur === 'function' ? valeur.bind(client) : valeur
  },
})
