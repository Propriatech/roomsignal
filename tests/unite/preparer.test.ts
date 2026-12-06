import { describe, expect, it } from 'vitest'
import type { MenageEcran } from '@/lib/ordre'
import {
  chambreRefusee,
  figerSiFaite,
  jourEnPhrase,
  jourValide,
  nouvelleValeur,
  resumer,
  texteEnvoi,
  textePied,
  texteReseau,
  titrePreparer,
  type LigneChoix,
} from '@/ecrans/direction/preparer/regles'

// Fabrique une ligne d'essai : seuls les champs utiles changent d'un essai à l'autre.
function ligne(chambre: string, champs: Partial<LigneChoix> = {}): LigneChoix {
  return { chambre_id: chambre, choix: 'recouche', personne_id: 'ana', en_attente: false, ...champs }
}

const PRENOMS: Record<string, string> = { ana: 'Ana', marta: 'Marta', elena: 'Élodie', zoe: 'Zoé' }
const prenomDe = (id: string) => PRENOMS[id] ?? 'Personne'

describe('resumer', () => {
  it('compte départs, recouches, sans ménage et lignes en attente', () => {
    const r = resumer(
      [
        ligne('101', { choix: 'depart' }),
        ligne('102', { choix: 'depart', en_attente: true }),
        ligne('103'),
        ligne('104', { choix: 'rien', personne_id: null, en_attente: true }),
        ligne('105', { choix: 'rien', personne_id: null }),
      ],
      prenomDe,
    )
    expect(r.departs).toBe(2)
    expect(r.recouches).toBe(1)
    expect(r.sans).toBe(2)
    expect(r.enAttente).toBe(2)
  })

  it('répartition par personne : chambres et départs, rangée par prénom, sans les personnes à zéro', () => {
    const r = resumer(
      [
        ligne('101', { choix: 'depart', personne_id: 'marta' }),
        ligne('102', { choix: 'recouche', personne_id: 'marta' }),
        ligne('103', { choix: 'depart', personne_id: 'elena' }),
        ligne('104', { choix: 'recouche', personne_id: 'ana' }),
        // « rien » ne compte pour personne, même si une personne traîne sur la ligne.
        ligne('105', { choix: 'rien', personne_id: 'zoe' }),
        // Chambre à faire sans personne : comptée dans les totaux, pas dans la répartition.
        ligne('106', { choix: 'depart', personne_id: null }),
      ],
      prenomDe,
    )
    expect(r.parPersonne).toEqual([
      { prenom: 'Ana', chambres: 1, departs: 0 },
      { prenom: 'Élodie', chambres: 1, departs: 1 },
      { prenom: 'Marta', chambres: 2, departs: 1 },
    ])
    expect(r.departs).toBe(3)
  })

  it('liste vide', () => {
    expect(resumer([], prenomDe)).toEqual({ departs: 0, recouches: 0, sans: 0, parPersonne: [], enAttente: 0 })
  })
})

describe('textePied', () => {
  const base = { fuseau: 'Europe/Zurich', jour: '2026-12-02', aujourdhui: '2026-12-02' }
  it('jour jamais envoyé', () => {
    expect(textePied({ ...base, enAttente: 38, envoyeeA: null })).toBe('Liste pas encore envoyée')
  })
  it('une chambre en attente : singulier', () => {
    expect(textePied({ ...base, enAttente: 1, envoyeeA: '2026-12-02T06:45:00+00:00' })).toBe(
      '1 chambre modifiée, pas encore envoyée',
    )
  })
  it('plusieurs chambres en attente : pluriel', () => {
    expect(textePied({ ...base, enAttente: 3, envoyeeA: '2026-12-02T06:45:00+00:00' })).toBe(
      '3 chambres modifiées, pas encore envoyées',
    )
  })
  it('envoyée, rien en attente : heure de l’envoi dans le fuseau de l’hôtel', () => {
    expect(textePied({ ...base, enAttente: 0, envoyeeA: '2026-12-02T06:45:00+00:00' })).toBe(
      'Liste envoyée à 7 h 45. Aucun changement en attente.',
    )
  })
  it('envoyée la veille du jour affiché (aujourd’hui) : « hier »', () => {
    expect(textePied({ ...base, enAttente: 0, envoyeeA: '2026-12-01T17:00:00+00:00' })).toBe(
      'Liste envoyée hier à 18 h 00. Aucun changement en attente.',
    )
  })
  it('envoyée plus tôt : le jour en toutes lettres', () => {
    expect(textePied({ ...base, enAttente: 0, envoyeeA: '2026-11-30T17:00:00+00:00' })).toBe(
      'Liste envoyée le lundi 30 novembre à 18 h 00. Aucun changement en attente.',
    )
  })
  it('jour futur envoyé aujourd’hui : « aujourd’hui », pas « hier »', () => {
    expect(
      textePied({ ...base, jour: '2026-12-03', enAttente: 0, envoyeeA: '2026-12-02T13:58:00+00:00' }),
    ).toBe('Liste envoyée aujourd’hui à 14 h 58. Aucun changement en attente.')
  })
})

describe('chambreRefusee', () => {
  it('trouve la chambre dans chaque refus du serveur qui en nomme une', () => {
    expect(chambreRefusee('La chambre 104 n’a personne : choisissez qui la fait.')).toBe('104')
    expect(chambreRefusee('La personne prévue pour la chambre 104 n’est plus active.')).toBe('104')
    expect(chambreRefusee('La chambre 104 est déjà faite : elle reste telle quelle.')).toBe('104')
  })
  it('numéro qui n’est pas un nombre', () => {
    expect(chambreRefusee('La chambre A1 n’a personne : choisissez qui la fait.')).toBe('A1')
    expect(chambreRefusee('La personne prévue pour la chambre A1 n’est plus active.')).toBe('A1')
  })
  it('message sans chambre : null', () => {
    expect(chambreRefusee('Ce jour est passé : il ne se prépare plus.')).toBeNull()
    expect(chambreRefusee('Pas de connexion. Réessayez dans un instant.')).toBeNull()
  })
})

describe('figerSiFaite', () => {
  const menage = (statut: MenageEcran['statut']): MenageEcran => ({
    id: 'm1', jour: '2026-12-02', chambre_id: '105', numero: '105', etage: 1, type_chambre: 'Double',
    personne_id: 'ana', type: 'recouche', statut, priorite: 1, termine_a: null, controle_a: null, note: null,
    commentaire: null, reprise_motif: null, reprise_a: null, client_present_a: null,
  })
  const brouillon = ligne('105', { choix: 'rien', personne_id: null, en_attente: true })
  it('chambre faite : type et personne réels, pas en attente', () => {
    expect(figerSiFaite(brouillon, menage('termine'))).toEqual({ chambre_id: '105', choix: 'recouche', personne_id: 'ana', en_attente: false })
    expect(figerSiFaite(brouillon, menage('controle')).choix).toBe('recouche')
  })
  it('chambre à faire ou sans ligne : inchangée', () => {
    expect(figerSiFaite(brouillon, menage('afaire'))).toBe(brouillon)
    expect(figerSiFaite(brouillon, null)).toBe(brouillon)
  })
})

describe('jourValide', () => {
  const AUJ = '2026-12-02'
  it('aujourd’hui, demain et J+60 acceptés', () => {
    expect(jourValide('2026-12-02', AUJ)).toBe('2026-12-02')
    expect(jourValide('2026-12-03', AUJ)).toBe('2026-12-03')
    expect(jourValide('2027-01-31', AUJ)).toBe('2027-01-31') // J+60
  })
  it('hier et J+61 refusés', () => {
    expect(jourValide('2026-12-01', AUJ)).toBeNull()
    expect(jourValide('2027-02-01', AUJ)).toBeNull()
  })
  it('format faux ou date impossible refusés', () => {
    expect(jourValide(null, AUJ)).toBeNull()
    expect(jourValide('', AUJ)).toBeNull()
    expect(jourValide('3/12/2026', AUJ)).toBeNull()
    expect(jourValide('2026-12-3', AUJ)).toBeNull()
    expect(jourValide('2026-12-32', AUJ)).toBeNull()
    expect(jourValide('2027-02-30', AUJ)).toBeNull()
    expect(jourValide('2026-12-05x', AUJ)).toBeNull()
  })
})

describe('nouvelleValeur / appliquerModif', () => {
  it('« Rien » efface la personne', () => {
    expect(nouvelleValeur(ligne('101', { choix: 'depart' }), { choix: 'rien' }, 'ana')).toEqual({
      choix: 'rien',
      personne_id: null,
      en_attente: true,
    })
  })
  it('« Rien » → « Départ » reprend la personne proposée avant', () => {
    const l = ligne('101', { choix: 'rien', personne_id: null })
    expect(nouvelleValeur(l, { choix: 'depart' }, 'marta')).toEqual({ choix: 'depart', personne_id: 'marta', en_attente: true })
  })
  it('« Rien » → « Recouche » sans personne proposée : reste sur « Choisir… » (null)', () => {
    const l = ligne('101', { choix: 'rien', personne_id: null })
    expect(nouvelleValeur(l, { choix: 'recouche' }, null)).toEqual({ choix: 'recouche', personne_id: null, en_attente: true })
  })
  it('« Départ » → « Recouche » garde la personne de la ligne', () => {
    expect(nouvelleValeur(ligne('101', { choix: 'depart', personne_id: 'ana' }), { choix: 'recouche' }, 'marta')).toEqual({
      choix: 'recouche',
      personne_id: 'ana',
      en_attente: true,
    })
  })
  it('changer la personne garde le choix', () => {
    expect(nouvelleValeur(ligne('101', { choix: 'depart' }), { personneId: 'marta' }, null)).toEqual({
      choix: 'depart',
      personne_id: 'marta',
      en_attente: true,
    })
  })
})

describe('titres et messages', () => {
  it('titrePreparer : aujourd’hui ou un autre jour', () => {
    expect(titrePreparer('2026-12-02', '2026-12-02')).toBe('Préparer la journée')
    expect(titrePreparer('2026-12-03', '2026-12-02')).toBe('Préparer le jeudi 3 décembre')
  })
  it('texteEnvoi : aujourd’hui, singulier et pluriel', () => {
    expect(texteEnvoi({ futur: false, jour: '2026-12-02', prevenues: 1, dejaEnvoyee: false })).toBe(
      'Liste envoyée. 1 personne prévenue, une seule fois.',
    )
    expect(texteEnvoi({ futur: false, jour: '2026-12-02', prevenues: 3, dejaEnvoyee: true })).toBe(
      'Liste envoyée. 3 personnes prévenues, une seule fois.',
    )
  })
  it('texteEnvoi : rien à envoyer sur un jour déjà envoyé', () => {
    expect(texteEnvoi({ futur: false, jour: '2026-12-02', prevenues: 0, dejaEnvoyee: true })).toBe('Aucun changement à envoyer.')
  })
  it('jourEnPhrase : « 1er » pour le premier du mois', () => {
    expect(jourEnPhrase('2026-12-01')).toBe('mardi 1er décembre')
    expect(jourEnPhrase('2026-12-10')).toBe('jeudi 10 décembre')
  })
  it('texteReseau : un seul message groupé', () => {
    expect(texteReseau(1)).toBe('Pas de connexion : 1 changement n’a pas été enregistré.')
    expect(texteReseau(3)).toBe('Pas de connexion : 3 changements n’ont pas été enregistrés.')
  })
  it('texteEnvoi : jour futur', () => {
    expect(texteEnvoi({ futur: true, jour: '2026-12-03', prevenues: 0, dejaEnvoyee: false })).toBe(
      'Liste du jeudi 3 décembre enregistrée. Les équipes la verront ce jour-là.',
    )
  })
})
