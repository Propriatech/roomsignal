import { describe, expect, it } from 'vitest'
import {
  decisionEffacement,
  fichierEnvEssais,
  MESSAGE_ENV_ABSENT,
  MESSAGE_LOCAL_INTROUVABLE,
  NOM_HOTEL_DEMO,
  NOM_HOTEL_ESSAIS,
  projetEssaiConfirme,
  resoudreEnvEssais,
  verifierBaseEffacable,
} from '../../scripts/garde-essais.mjs'

describe('decisionEffacement', () => {
  it('base sans personne : effaçable (projet d’essai neuf)', () => {
    expect(decisionEffacement({ nbPersonnes: 0, nomHotel: null }).effacable).toBe(true)
  })
  it('noms posés par les essais et la démonstration : effaçable', () => {
    expect(decisionEffacement({ nbPersonnes: 5, nomHotel: NOM_HOTEL_ESSAIS }).effacable).toBe(true)
    expect(decisionEffacement({ nbPersonnes: 5, nomHotel: NOM_HOTEL_DEMO }).effacable).toBe(true)
  })
  it('des personnes et aucun nom (une installation d’hôtel) : refusé', () => {
    const d = decisionEffacement({ nbPersonnes: 3, nomHotel: null })
    expect(d.effacable).toBe(false)
    expect(d.raison).toContain('rien n')
  })
  it('des personnes et un autre nom : refusé, même proche', () => {
    expect(decisionEffacement({ nbPersonnes: 1, nomHotel: 'Hôtel des Alpes' }).effacable).toBe(false)
    expect(decisionEffacement({ nbPersonnes: 1, nomHotel: "Hôtel d'essai" }).effacable).toBe(false)
    expect(decisionEffacement({ nbPersonnes: 1, nomHotel: '' }).effacable).toBe(false)
  })
})

describe('fichierEnvEssais', () => {
  const racine = '/depot'
  const aucun = () => false
  it('ROOMSIGNAL_ENV d’abord', () => {
    expect(fichierEnvEssais({ env: { ROOMSIGNAL_ENV: '/ailleurs/.env' }, racine, existe: () => true })).toBe('/ailleurs/.env')
  })
  it('sinon .env.essais à la racine s’il existe', () => {
    expect(fichierEnvEssais({ env: {}, racine, existe: (c) => c === '/depot/.env.essais' })).toBe('/depot/.env.essais')
  })
  it('sinon le chemin de .roomsignal-local (commentaires et lignes vides ignorés)', () => {
    const lire = () => '# commentaire\n\n  /mon/poste/.env  \n'
    expect(fichierEnvEssais({ env: {}, racine, existe: (c) => c === '/depot/.roomsignal-local', lire })).toBe('/mon/poste/.env')
  })
  it('rien du tout : .env.essais par défaut', () => {
    expect(fichierEnvEssais({ env: {}, racine, existe: aucun })).toBe('/depot/.env.essais')
  })
})

describe('projetEssaiConfirme', () => {
  const ok = { ESSAIS_PROJECT_REF: 'abc', SUPABASE_PROJECT_REF: 'abc', SUPABASE_URL: 'https://abc.example' }
  it('les trois concordent', () => expect(projetEssaiConfirme(ok)).toBe(true))
  it('vide, différent ou absent de l’adresse : refusé', () => {
    expect(projetEssaiConfirme({ ...ok, ESSAIS_PROJECT_REF: '' })).toBe(false)
    expect(projetEssaiConfirme({ ...ok, SUPABASE_PROJECT_REF: 'xyz' })).toBe(false)
    expect(projetEssaiConfirme({ ...ok, SUPABASE_URL: 'https://xyz.example' })).toBe(false)
  })
})

describe('resoudreEnvEssais : fichier de réglages introuvable', () => {
  const racine = '/depot'
  it('rien du tout : un seul message, qui nomme les trois options sans aucun chemin', () => {
    expect(() => resoudreEnvEssais({ env: {}, racine, existe: () => false })).toThrow(MESSAGE_ENV_ABSENT)
    expect(MESSAGE_ENV_ABSENT).toContain('ROOMSIGNAL_ENV')
    expect(MESSAGE_ENV_ABSENT).toContain('./.env.essais')
    expect(MESSAGE_ENV_ABSENT).toContain('./.roomsignal-local')
    expect(MESSAGE_ENV_ABSENT).not.toContain('/depot')
  })
  it('ROOMSIGNAL_ENV vers un fichier absent : même message', () => {
    expect(() => resoudreEnvEssais({ env: { ROOMSIGNAL_ENV: '/nulle/part/.env' }, racine, existe: () => false })).toThrow(
      MESSAGE_ENV_ABSENT,
    )
  })
  it('.roomsignal-local vers un fichier absent : erreur claire, sans le chemin', () => {
    const lire = () => '/mon/poste/.env\n'
    const existe = (c: string) => c === '/depot/.roomsignal-local'
    expect(() => resoudreEnvEssais({ env: {}, racine, existe, lire })).toThrow(MESSAGE_LOCAL_INTROUVABLE)
    expect(MESSAGE_LOCAL_INTROUVABLE).not.toContain('/mon/poste')
  })
  it('.roomsignal-local vide (que des commentaires) : message commun', () => {
    const existe = (c: string) => c === '/depot/.roomsignal-local'
    expect(() => resoudreEnvEssais({ env: {}, racine, existe, lire: () => '# rien\n' })).toThrow(MESSAGE_ENV_ABSENT)
  })
  it('fichier trouvé : son chemin', () => {
    const lire = () => '/mon/poste/.env\n'
    const existe = (c: string) => c === '/depot/.roomsignal-local' || c === '/mon/poste/.env'
    expect(resoudreEnvEssais({ env: {}, racine, existe, lire })).toBe('/mon/poste/.env')
  })
})

describe('verifierBaseEffacable (faux client)', () => {
  /** Faux client : réponses imposées pour le compte des personnes et pour reglages. */
  function client(personnes: { count: number | null; error?: { message: string } | null }, nomHotel: string | null = null) {
    return {
      from: (table: string) => ({
        select: () =>
          table === 'personnes'
            ? Promise.resolve({ count: personnes.count, error: personnes.error ?? null })
            : { limit: () => Promise.resolve({ data: [{ nom_hotel: nomHotel }], error: null }) },
      }),
    }
  }
  it('lecture en erreur : refus', async () => {
    await expect(verifierBaseEffacable(client({ count: null, error: { message: 'x' } }))).rejects.toThrow('Garde-fou')
  })
  it('compte absent (null) sans erreur : refus, jamais « 0 personne »', async () => {
    await expect(verifierBaseEffacable(client({ count: null }))).rejects.toThrow('Garde-fou')
  })
  it('0 personne : effaçable', async () => {
    expect((await verifierBaseEffacable(client({ count: 0 }))).effacable).toBe(true)
  })
  it('des personnes et le nom d’essai : effaçable', async () => {
    expect((await verifierBaseEffacable(client({ count: 5 }, NOM_HOTEL_ESSAIS))).effacable).toBe(true)
  })
  it('des personnes et un autre nom : refus', async () => {
    await expect(verifierBaseEffacable(client({ count: 5 }, 'Hôtel des Alpes'))).rejects.toThrow('Refusé')
  })
})
