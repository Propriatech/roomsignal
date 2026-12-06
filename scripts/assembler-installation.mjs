// Assemble supabase/installation.sql : une vérification préalable, toutes les migrations dans l'ordre,
// puis une vérification finale. Lancer depuis roomsignal/ : npm run installation:assembler
//
// Le fichier produit se colle tel quel dans l'éditeur SQL de Supabase et se relance sans casse.
// Les mêmes morceaux sont aussi écrits, numérotés, dans supabase/.installation-parties/ (ignoré par Git),
// pour qui doit les passer un par un (outil qui limite la taille d'une requête).
//
// Une seule retouche est appliquée aux migrations (voir TRANSFORMATIONS) : elle ne change rien sur une
// base neuve et empêche une relance de recréer des valeurs de départ que l'hôtel a supprimées.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const racine = fileURLToPath(new URL('..', import.meta.url))
const dossierMigrations = join(racine, 'supabase', 'migrations')
const sortie = join(racine, 'supabase', 'installation.sql')
const dossierParties = join(racine, 'supabase', '.installation-parties')

/**
 * Retouches minimales, chacune exigée exactement une fois (sinon l'assemblage s'arrête).
 * 0001 : les types de chambre de départ ne sont posés que si la table est vide. Sur une base neuve,
 * résultat identique ; à une relance (mise à jour), un type supprimé par l'hôtel ne revient pas.
 */
const TRANSFORMATIONS = [
  {
    fichier: '0001_tables.sql',
    avant: `insert into public.types_chambre (nom)
values ('Simple'), ('Double'), ('Famille'), ('Suite'), ('Appartement')
on conflict (nom) do nothing;`,
    apres: `-- [installation.sql] posés seulement si la table est vide (première installation) :
-- une relance ne recrée pas un type que l'hôtel a supprimé.
insert into public.types_chambre (nom)
select v.nom
from (values ('Simple'), ('Double'), ('Famille'), ('Suite'), ('Appartement')) as v (nom)
where not exists (select 1 from public.types_chambre)
on conflict (nom) do nothing;`,
  },
]

const VERIFICATION_PREALABLE = `-- Le projet doit être un projet Supabase : schémas auth et storage, rôles du navigateur.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth')
     or to_regclass('auth.users') is null
     or to_regprocedure('auth.uid()') is null then
    raise exception 'RoomSignal : schéma « auth » de Supabase introuvable. Ce fichier se colle dans l''éditeur SQL d''un projet Supabase, pas dans un Postgres ordinaire.';
  end if;
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then
    raise exception 'RoomSignal : stockage Supabase (schéma « storage ») introuvable. Vérifier que le projet Supabase est complètement démarré, puis relancer.';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'anon')
     or not exists (select 1 from pg_roles where rolname = 'authenticated')
     or not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'RoomSignal : rôles anon / authenticated / service_role introuvables. Ce fichier est fait pour un projet Supabase.';
  end if;
  if to_regprocedure('gen_random_uuid()') is null then
    raise exception 'RoomSignal : fonction gen_random_uuid() introuvable (Postgres 13 ou plus récent requis).';
  end if;
end
$$;`

const VERIFICATION_FINALE = `-- Tout ce dont le site et les fonctions ont besoin doit être là ; sinon, message clair.
do $$
declare
  t text;
  manquant text[] := '{}';
begin
  foreach t in array array['reglages', 'types_chambre', 'chambres', 'personnes', 'journees', 'menages',
                           'preparation', 'signalements', 'notifications', 'notifications_lues',
                           'activite', 'tentatives_connexion', 'abonnements_push']
  loop
    if to_regclass('public.' || t) is null then
      manquant := manquant || t;
    elsif not (select c.relrowsecurity from pg_class c where c.oid = to_regclass('public.' || t)) then
      raise exception 'RoomSignal : la table public.% n''a pas ses règles d''accès (RLS). Relancer installation.sql en entier.', t;
    end if;
  end loop;
  if array_length(manquant, 1) > 0 then
    raise exception 'RoomSignal : tables manquantes : %. Relancer installation.sql en entier.', array_to_string(manquant, ', ');
  end if;
  if not exists (select 1 from public.reglages) then
    raise exception 'RoomSignal : la ligne de réglages manque. Relancer installation.sql en entier.';
  end if;
  if to_regprocedure('public.premier_compte(text, text)') is null or to_regprocedure('prive.moi()') is null then
    raise exception 'RoomSignal : fonctions de la base manquantes. Relancer installation.sql en entier.';
  end if;
  if not exists (select 1 from storage.buckets where id = 'signalements' and not public) then
    raise exception 'RoomSignal : l''espace de stockage privé « signalements » manque. Relancer installation.sql en entier.';
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'menages') then
    raise exception 'RoomSignal : le temps réel n''est pas branché sur public.menages. Relancer installation.sql en entier.';
  end if;
  raise notice 'RoomSignal : installation vérifiée, tout est en place.';
end
$$;`

function banniere(titre) {
  const ligne = '-- ' + '='.repeat(96)
  return `${ligne}\n-- ${titre}\n${ligne}\n`
}

const fichiers = readdirSync(dossierMigrations).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort()
if (fichiers.length === 0) throw new Error('Aucune migration trouvée dans supabase/migrations/')

const restantes = new Map(TRANSFORMATIONS.map((t) => [t, 0]))
const parties = [{ titre: 'Partie 0 · Vérification préalable', sql: VERIFICATION_PREALABLE }]
for (const f of fichiers) {
  let sql = readFileSync(join(dossierMigrations, f), 'utf8').replace(/\r\n/g, '\n').trimEnd()
  if (!sql.replace(/--[^\n]*/g, '').trim()) throw new Error(`Migration vide (ou seulement des commentaires) : ${f}. La compléter ou la retirer.`)
  for (const t of TRANSFORMATIONS.filter((t) => t.fichier === f)) {
    const n = sql.split(t.avant).length - 1
    if (n !== 1) throw new Error(`Retouche de ${f} : texte attendu trouvé ${n} fois (1 attendu). Mettre à jour TRANSFORMATIONS.`)
    sql = sql.replace(t.avant, t.apres)
    restantes.set(t, 1)
  }
  parties.push({ titre: `Partie ${parties.length} · supabase/migrations/${f}`, sql })
}
for (const [t, fait] of restantes) {
  if (!fait) throw new Error(`Retouche jamais appliquée : ${t.fichier} introuvable.`)
}

// desinstallation.sql doit connaître chaque fonction, table et type public créés par les migrations.
const desinstallation = readFileSync(join(racine, 'supabase', 'desinstallation.sql'), 'utf8')
const toutes = fichiers.map((f) => readFileSync(join(dossierMigrations, f), 'utf8')).join('\n')
const oublis = new Set()
for (const m of toutes.matchAll(/create\s+(?:or\s+replace\s+)?(?:function|view)\s+public\.(\w+)/gi)) {
  if (!desinstallation.includes(`'${m[1]}'`) && !desinstallation.includes(`public.${m[1]}`)) oublis.add(m[1])
}
for (const m of toutes.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)) {
  if (!desinstallation.includes(`public.${m[1]};`)) oublis.add(m[1])
}
for (const m of toutes.matchAll(/create\s+type\s+public\.(\w+)/gi)) {
  if (!desinstallation.includes(`public.${m[1]};`)) oublis.add(m[1])
}
if (oublis.size) throw new Error(`supabase/desinstallation.sql ne retire pas : ${[...oublis].join(', ')}. L'y ajouter.`)
parties.push({ titre: `Partie ${parties.length} · Vérification finale`, sql: VERIFICATION_FINALE })

const entete = `-- ${'='.repeat(96)}
-- RoomSignal · installation.sql
--
-- FICHIER GÉNÉRÉ, NE PAS MODIFIER À LA MAIN. Source : supabase/migrations/*.sql,
-- assemblées par scripts/assembler-installation.mjs (npm run installation:assembler).
--
-- Ce que c'est : toute la base de RoomSignal (tables, règles d'accès, fonctions, temps réel,
-- espace de stockage privé des photos) pour UN hôtel, dans un projet Supabase neuf.
--
-- Comment le lancer : Supabase > le projet de l'hôtel > SQL Editor > New query, coller TOUT ce
-- fichier, puis « Run ». Résultat attendu : « Success. No rows returned ».
--
-- Relançable : le relancer sur une base déjà installée ne produit aucune erreur et ne duplique
-- rien. C'est aussi la façon de mettre à jour une installation (voir INSTALLATION.md).
--
-- Valeurs de départ posées à la première installation seulement : la ligne de réglages
-- (fuseau Europe/Zurich, motifs de signalement et commentaires de contrôle courants) et cinq
-- types de chambre (Simple, Double, Famille, Suite, Appartement), modifiables dans Réglages.
--
-- ${parties.length} parties : vérification préalable, ${fichiers.length} migrations, vérification finale.
-- ${'='.repeat(96)}
`

const corps = parties.map((p) => `${banniere(p.titre)}\n${p.sql}\n`).join('\n')
writeFileSync(sortie, `${entete}\n${corps}`)

rmSync(dossierParties, { recursive: true, force: true })
mkdirSync(dossierParties, { recursive: true })
parties.forEach((p, i) => {
  writeFileSync(join(dossierParties, `${String(i).padStart(2, '0')}.sql`), `${banniere(p.titre)}\n${p.sql}\n`)
})

console.log(`installation.sql : ${parties.length} parties, ${fichiers.length} migrations (${fichiers[0]} → ${fichiers.at(-1)}).`)
