// Photos des signalements : seau privé « signalements » et ses règles (migration 0013).
// Qui fait quoi :
//   déposer : un employé actif, sous le jour de l'hôtel et une chambre qu'il a aujourd'hui,
//             nom exact AAAA-MM-JJ/<chambre>/<uuid>.jpg, JPEG de 2 Mo au plus ;
//   lire (lien signé, téléchargement) : contrôleuse et direction, tout ; un employé, ses propres photos ;
//   remplacer, supprimer : personne ; visiteur sans session : rien.
// Chaque appel passe par le client supabase-js d'une vraie session (en()), comme le navigateur.
import { beforeEach, describe, expect, test } from 'vitest'
import { decaler } from '../../src/lib/jour'
import { admin, anonyme, en, remettreAZero, type Client, type Jeu } from '../outils'

const SEAU = 'signalements'
let jeu: Jeu

/** Tous les objets du seau (clé de service), en descendant dans les dossiers. */
async function tousLesObjets(dossier = ''): Promise<string[]> {
  const r = await admin.storage.from(SEAU).list(dossier, { limit: 1000 })
  if (r.error) {
    if (/not found/i.test(r.error.message)) return [] // seau pas encore créé (avant la migration)
    throw new Error(`list ${dossier} : ${r.error.message}`)
  }
  const noms: string[] = []
  for (const o of r.data) {
    const chemin = dossier ? `${dossier}/${o.name}` : o.name
    if (o.id === null) noms.push(...(await tousLesObjets(chemin))) // dossier
    else noms.push(chemin)
  }
  return noms
}

/** Vide le seau : remettreAZero() ne touche pas au stockage. */
async function viderSeau(): Promise<void> {
  const noms = await tousLesObjets()
  if (noms.length === 0) return
  const r = await admin.storage.from(SEAU).remove(noms)
  if (r.error) throw new Error(`remove : ${r.error.message}`)
}

beforeEach(async () => {
  jeu = await remettreAZero()
  await viderSeau()
})

/** Faux JPEG (en-tête JPEG + octets) de la taille voulue. */
function jpeg(taille = 2048): Blob {
  const octets = new Uint8Array(taille)
  octets.set([0xff, 0xd8, 0xff, 0xe0])
  return new Blob([octets], { type: 'image/jpeg' })
}

const chemin = (chambre: string, jour = jeu.jour) => `${jour}/${chambre}/${crypto.randomUUID()}.jpg`

async function deposer(c: Client, nom: string, blob: Blob = jpeg(), type = 'image/jpeg') {
  return c.storage.from(SEAU).upload(nom, blob, { contentType: type })
}

/** Dépôt qui doit réussir. */
async function deposerOk(c: Client, nom: string, blob: Blob = jpeg()): Promise<void> {
  const r = await deposer(c, nom, blob)
  if (r.error) throw new Error(`upload ${nom} : ${r.error.message}`)
}

/** Taille de l'objet lu avec la clé de service, null s'il n'existe pas. */
async function tailleReelle(nom: string): Promise<number | null> {
  const r = await admin.storage.from(SEAU).download(nom)
  return r.error ? null : r.data.size
}

describe('le seau', () => {
  test('privé, 2 Mo au plus, JPEG seulement', async () => {
    const r = await admin.storage.getBucket(SEAU)
    expect(r.error).toBeNull()
    expect(r.data).toMatchObject({ public: false, file_size_limit: 2097152, allowed_mime_types: ['image/jpeg'] })
  })

  test('lien public : refusé (le seau n’est pas public)', async () => {
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(await en('Ana'), nom)
    const lien = anonyme().storage.from(SEAU).getPublicUrl(nom).data.publicUrl
    const reponse = await fetch(lien)
    await reponse.arrayBuffer()
    expect(reponse.ok).toBe(false)
  })
})

describe('déposer', () => {
  test('Ana, jour de l’hôtel, une de SES chambres : accepté', async () => {
    const ana = await en('Ana')
    const nom = chemin(jeu.chambres['101'])
    const r = await deposer(ana, nom)
    expect(r.error).toBeNull()
    expect(await tailleReelle(nom)).toBe(2048)
    // L'autre chambre d'Ana aussi.
    expect((await deposer(ana, chemin(jeu.chambres['102']))).error).toBeNull()
  })

  test('chambre d’une autre personne ou sans ménage aujourd’hui : refusé', async () => {
    const ana = await en('Ana')
    for (const numero of ['201', '103'] as const) {
      const nom = chemin(jeu.chambres[numero])
      expect((await deposer(ana, nom)).error).not.toBeNull()
      expect(await tailleReelle(nom)).toBeNull()
    }
  })

  test('hier ou demain : refusé', async () => {
    const ana = await en('Ana')
    for (const jour of [decaler(jeu.jour, -1), decaler(jeu.jour, 1)]) {
      const nom = chemin(jeu.chambres['101'], jour)
      expect((await deposer(ana, nom)).error).not.toBeNull()
      expect(await tailleReelle(nom)).toBeNull()
    }
  })

  test('fichier de 3 Mo : refusé', async () => {
    const nom = chemin(jeu.chambres['101'])
    expect((await deposer(await en('Ana'), nom, jpeg(3 * 1024 * 1024))).error).not.toBeNull()
    expect(await tailleReelle(nom)).toBeNull()
  })

  test('PNG, autre type, mauvaise extension : refusé', async () => {
    const ana = await en('Ana')
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], { type: 'image/png' })
    const base = `${jeu.jour}/${jeu.chambres['101']}/${crypto.randomUUID()}`
    const essais: [string, Blob, string][] = [
      [`${base}.jpg`, png, 'image/png'],
      [`${base}.jpg`, new Blob(['<p>x</p>'], { type: 'text/html' }), 'text/html'],
      [`${base}.png`, jpeg(), 'image/jpeg'],
      [`${base}.jpeg`, jpeg(), 'image/jpeg'],
      [`${base}.JPG`, jpeg(), 'image/jpeg'],
      [`${base}`, jpeg(), 'image/jpeg'],
    ]
    for (const [nom, blob, type] of essais) {
      expect((await deposer(ana, nom, blob, type)).error, `${nom} ${type}`).not.toBeNull()
      expect(await tailleReelle(nom)).toBeNull()
    }
  })

  test('dossiers en trop, « .. », nom pas en uuid : refusé', async () => {
    const ana = await en('Ana')
    const ch = jeu.chambres['101']
    const u = crypto.randomUUID()
    const noms = [
      `${jeu.jour}/${ch}/sous/${u}.jpg`,
      `x/${jeu.jour}/${ch}/${u}.jpg`,
      `${jeu.jour}/${ch}/../${u}.jpg`,
      `${jeu.jour}/${ch}/photo.jpg`,
      `${jeu.jour}/pas-une-chambre/${u}.jpg`,
      `${jeu.jour}/${ch.toUpperCase()}/${u}.jpg`,
      `${jeu.jour}/${u}.jpg`,
    ]
    for (const nom of noms) {
      expect((await deposer(ana, nom)).error, nom).not.toBeNull()
    }
    expect(await tousLesObjets()).toEqual([])
  })

  test('« .. » dans le nom : jamais d’objet dont le nom contient « .. »', async () => {
    // L'adresse est normalisée avant d'arriver au serveur : « 2026-12-02/../2026-12-02/… » devient un nom
    // valide (et accepté s'il l'est), « …/<chambre>/../x.jpg » perd la chambre (et est refusé).
    const ana = await en('Ana')
    const ch = jeu.chambres['101']
    await deposer(ana, `${jeu.jour}/../${jeu.jour}/${ch}/${crypto.randomUUID()}.jpg`)
    await deposer(ana, `../${jeu.jour}/${ch}/${crypto.randomUUID()}.jpg`)
    for (const nom of await tousLesObjets()) {
      expect(nom).not.toContain('..')
      expect(nom).toMatch(new RegExp(`^${jeu.jour}/${ch}/[0-9a-f-]{36}\\.jpg$`))
    }
  })

  test('contrôleuse, direction, visiteur sans session : refusé', async () => {
    for (const c of [await en('Sofia'), await en('Direction'), anonyme()]) {
      expect((await deposer(c, chemin(jeu.chambres['101']))).error).not.toBeNull()
    }
    expect(await tousLesObjets()).toEqual([])
  })

  test('employé désactivé (session encore ouverte) : refusé', async () => {
    const ana = await en('Ana')
    const r = await admin.from('personnes').update({ active: false }).eq('id', jeu.personnes.Ana).select('id')
    expect(r.error).toBeNull()
    expect((await deposer(ana, chemin(jeu.chambres['101']))).error).not.toBeNull()
    expect(await tousLesObjets()).toEqual([])
  })
})

describe('lire', () => {
  test('Sofia et la direction : lien signé qui rend les octets, téléchargement', async () => {
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(await en('Ana'), nom, jpeg(5000))
    for (const prenom of ['Sofia', 'Direction'] as const) {
      const c = await en(prenom)
      const lien = await c.storage.from(SEAU).createSignedUrl(nom, 3600)
      expect(lien.error, prenom).toBeNull()
      const reponse = await fetch(lien.data!.signedUrl)
      expect(reponse.status).toBe(200)
      expect((await reponse.arrayBuffer()).byteLength).toBe(5000)
      const d = await c.storage.from(SEAU).download(nom)
      expect(d.error).toBeNull()
      expect(d.data!.size).toBe(5000)
    }
  })

  test('Ana : lien signé de SA photo', async () => {
    const ana = await en('Ana')
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(ana, nom)
    const lien = await ana.storage.from(SEAU).createSignedUrl(nom, 3600)
    expect(lien.error).toBeNull()
    const reponse = await fetch(lien.data!.signedUrl)
    expect(reponse.status).toBe(200)
    await reponse.arrayBuffer()
  })

  test('Marta, Elena, visiteur sans session : ni lien signé ni téléchargement de la photo d’Ana', async () => {
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(await en('Ana'), nom)
    for (const c of [await en('Marta'), await en('Elena'), anonyme()]) {
      expect((await c.storage.from(SEAU).createSignedUrl(nom, 3600)).error).not.toBeNull()
      expect((await c.storage.from(SEAU).download(nom)).error).not.toBeNull()
    }
  })
})

describe('remplacer, supprimer : personne', () => {
  test('remove, update, upload avec upsert : sans effet, pour Ana, Sofia et la direction', async () => {
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(await en('Ana'), nom, jpeg(4000))
    for (const prenom of ['Ana', 'Sofia', 'Direction'] as const) {
      const c = await en(prenom)
      const supprime = await c.storage.from(SEAU).remove([nom])
      // Sans règle de suppression, l'API ne signale pas toujours d'erreur : elle ne supprime simplement rien.
      expect(supprime.data ?? []).toEqual([])
      expect((await c.storage.from(SEAU).update(nom, jpeg(100), { contentType: 'image/jpeg' })).error, prenom).not.toBeNull()
      expect(
        (await c.storage.from(SEAU).upload(nom, jpeg(100), { contentType: 'image/jpeg', upsert: true })).error,
        prenom,
      ).not.toBeNull()
      expect(await tailleReelle(nom)).toBe(4000)
    }
    // Visiteur sans session non plus.
    await anonyme().storage.from(SEAU).remove([nom])
    expect(await tailleReelle(nom)).toBe(4000)
  })
})

describe('de bout en bout', () => {
  test('dépôt puis signaler(…, p_photo) : chemin enregistré, « (photo jointe) » dans la notification', async () => {
    const ana = await en('Ana')
    const nom = chemin(jeu.chambres['101'])
    await deposerOk(ana, nom)
    const r = await ana.rpc('signaler', {
      p_chambre: jeu.chambres['101'],
      p_motifs: ['Ampoule'],
      p_detail: '',
      p_photo: nom,
    })
    expect(r.error).toBeNull()
    const s = await admin.from('signalements').select('photo_chemin').eq('id', r.data!).single()
    expect(s.data?.photo_chemin).toBe(nom)
    const n = await admin.from('notifications').select('texte').eq('pour_role', 'controleuse')
    // Le serveur met des espaces insécables dans les guillemets : on compare sans elles.
    expect(n.data?.map((x) => x.texte.replace(/\u00a0|\u202f/g, ' '))).toEqual([
      'Ana signale « Ampoule », chambre 101 (photo jointe)',
    ])

    // Sofia lit le chemin dans la table, puis obtient un lien signé.
    const sofia = await en('Sofia')
    const lu = await sofia.from('signalements').select('photo_chemin').eq('id', r.data!).single()
    expect(lu.data?.photo_chemin).toBe(nom)
    expect((await sofia.storage.from(SEAU).createSignedUrl(nom, 3600)).error).toBeNull()
  })
})
