-- ================================================================================================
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
-- 18 parties : vérification préalable, 16 migrations, vérification finale.
-- ================================================================================================

-- ================================================================================================
-- Partie 0 · Vérification préalable
-- ================================================================================================

-- Le projet doit être un projet Supabase : schémas auth et storage, rôles du navigateur.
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
$$;

-- ================================================================================================
-- Partie 1 · supabase/migrations/0001_tables.sql
-- ================================================================================================

-- RoomSignal · 0001 · Tables
-- Les règles de lecture et les droits arrivent en 0002. Fichier rejouable (installateur final).

create schema if not exists prive;

-- Types ----------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'role_personne') then
    create type public.role_personne as enum ('employe', 'controleuse', 'direction');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'type_menage') then
    create type public.type_menage as enum ('depart', 'recouche');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'choix_menage') then
    create type public.choix_menage as enum ('depart', 'recouche', 'rien');
  end if;
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where n.nspname = 'public' and t.typname = 'statut_menage') then
    create type public.statut_menage as enum ('afaire', 'termine', 'controle');
  end if;
end
$$;

-- Tables ---------------------------------------------------------------------

-- Une seule ligne : id vaut toujours true.
create table if not exists public.reglages (
  id                    boolean primary key default true check (id),
  nom_hotel             text,
  fuseau                text not null default 'Europe/Zurich',
  motifs_signalement    text[] not null default '{}',
  commentaires_controle text[] not null default '{}'
);

create table if not exists public.types_chambre (
  id  uuid primary key default gen_random_uuid(),
  nom text not null unique
);

create table if not exists public.chambres (
  id      uuid primary key default gen_random_uuid(),
  numero  text not null unique,
  etage   int,
  type_id uuid references public.types_chambre (id),
  active  boolean not null default true
);

create table if not exists public.personnes (
  id             uuid primary key default gen_random_uuid(),
  prenom         text not null,
  role           public.role_personne not null,
  code_empreinte text unique,
  active         boolean not null default true,
  -- Compte Supabase Auth technique ; supprimé quand le code change ou la personne est désactivée.
  compte_id      uuid unique references auth.users (id) on delete set null
);

create table if not exists public.journees (
  jour       date primary key,
  envoyee_a  timestamptz
);

create table if not exists public.menages (
  id               uuid primary key default gen_random_uuid(),
  jour             date not null,
  chambre_id       uuid not null references public.chambres (id),
  type             public.type_menage not null,
  personne_id      uuid not null references public.personnes (id),
  statut           public.statut_menage not null default 'afaire',
  priorite         int not null default 0,
  termine_a        timestamptz,
  controle_a       timestamptz,
  note             smallint check (note between 1 and 3),
  commentaire      text,
  reprise_motif    text,
  reprise_a        timestamptz,
  client_present_a timestamptz,
  unique (jour, chambre_id)
);

create table if not exists public.preparation (
  jour        date not null,
  chambre_id  uuid not null references public.chambres (id),
  choix       public.choix_menage not null,
  personne_id uuid references public.personnes (id),
  primary key (jour, chambre_id)
);

create table if not exists public.signalements (
  id           uuid primary key default gen_random_uuid(),
  jour         date not null,
  chambre_id   uuid not null references public.chambres (id),
  personne_id  uuid not null references public.personnes (id),
  motifs       text[] not null default '{}',
  detail       text,
  photo_chemin text,
  cree_a       timestamptz not null default now()
);

create table if not exists public.notifications (
  id            uuid primary key default gen_random_uuid(),
  cree_a        timestamptz not null default now(),
  texte         text not null,
  pour_role     public.role_personne,
  pour_personne uuid references public.personnes (id) on delete cascade,
  chambre_id    uuid references public.chambres (id)
);

create table if not exists public.notifications_lues (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  personne_id     uuid not null references public.personnes (id) on delete cascade,
  primary key (notification_id, personne_id)
);

create table if not exists public.activite (
  id     uuid primary key default gen_random_uuid(),
  cree_a timestamptz not null default now(),
  jour   date not null,
  texte  text not null
);

-- Schéma privé : jamais exposé au navigateur.
create table if not exists prive.tentatives_connexion (
  id       bigint generated always as identity primary key,
  appareil text,
  ip       text,
  cree_a   timestamptz not null default now()
);

-- Index ----------------------------------------------------------------------

create index if not exists menages_jour_personne_idx on public.menages (jour, personne_id);
create index if not exists signalements_jour_idx on public.signalements (jour);
create index if not exists notifications_cree_a_idx on public.notifications (cree_a);

-- Valeurs de départ ----------------------------------------------------------

insert into public.reglages (id, motifs_signalement, commentaires_controle)
values (
  true,
  '{Ampoule,"Linge manquant",Fuite,Chauffage,"Objet oublié",Minibar,Dégât}',
  '{"Rien à signaler",Poussière,"Salle de bain","Linge manquant",Vitres,Poubelles}'
)
on conflict (id) do nothing;

-- [installation.sql] posés seulement si la table est vide (première installation) :
-- une relance ne recrée pas un type que l'hôtel a supprimé.
insert into public.types_chambre (nom)
select v.nom
from (values ('Simple'), ('Double'), ('Famille'), ('Suite'), ('Appartement')) as v (nom)
where not exists (select 1 from public.types_chambre)
on conflict (nom) do nothing;

-- ================================================================================================
-- Partie 2 · supabase/migrations/0002_regles.sql
-- ================================================================================================

-- RoomSignal · 0002 · Règles de lecture
-- Lecture : règles RLS par rôle. Écriture : aucune en direct ; elle passera par des fonctions
-- « security definer » (tâches suivantes). Fichier rejouable.

-- Schéma privé ----------------------------------------------------------------
-- Jamais exposé à l'API (absent des schémas servis par PostgREST) et fermé aux rôles du navigateur.
create schema if not exists prive;
revoke all on schema prive from public, anon, authenticated;
revoke all on all tables in schema prive from public, anon, authenticated;
alter table prive.tentatives_connexion enable row level security;

-- Personne connectée : la ligne active dont compte_id = auth.uid(), sinon rien (null).
create or replace function prive.moi()
returns public.personnes
language sql
stable
security definer
set search_path = ''
as $$
  select p.*
  from public.personnes p
  where p.compte_id = auth.uid()
    and p.active
$$;

-- Appelée DANS les règles, qui s'exécutent avec le rôle de la requête : authenticated doit
-- pouvoir l'exécuter. Les règles sont enregistrées déjà résolues, l'usage du schéma
-- n'est donc pas nécessaire (vérifié par les essais). anon n'en a pas besoin : aucune règle pour lui.
revoke all on function prive.moi() from public, anon, authenticated;
grant execute on function prive.moi() to authenticated;

-- Jour de l'hôtel, dans son fuseau (Europe/Zurich si les réglages sont vides).
create or replace function public.aujourd_hui()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone coalesce(
    (select r.fuseau from public.reglages r where r.id limit 1),
    'Europe/Zurich'
  ))::date
$$;

revoke all on function public.aujourd_hui() from public, anon, authenticated;
grant execute on function public.aujourd_hui() to authenticated;

-- Droits des tables ----------------------------------------------------------
-- anon : rien du tout. authenticated : lecture seule (filtrée par les règles ci-dessous).
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select on
  public.reglages, public.types_chambre, public.chambres, public.journees, public.menages,
  public.preparation, public.signalements, public.notifications, public.notifications_lues,
  public.activite
to authenticated;
-- personnes : toutes les colonnes sauf code_empreinte.
grant select (id, prenom, role, active, compte_id) on public.personnes to authenticated;

-- Les tables et fonctions créées plus tard dans public n'ouvrent rien à anon par défaut,
-- ni d'écriture directe à authenticated.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger on tables from authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

-- RLS partout ----------------------------------------------------------------
alter table public.reglages           enable row level security;
alter table public.types_chambre      enable row level security;
alter table public.chambres           enable row level security;
alter table public.personnes          enable row level security;
alter table public.journees           enable row level security;
alter table public.menages            enable row level security;
alter table public.preparation        enable row level security;
alter table public.signalements       enable row level security;
alter table public.notifications      enable row level security;
alter table public.notifications_lues enable row level security;
alter table public.activite           enable row level security;

-- Règles de lecture (authenticated seulement ; aucune règle insert/update/delete) --------
-- (select …) autour des fonctions : évaluées une fois par requête, pas par ligne.

-- Commun à toute personne active : réglages, types, chambres.
drop policy if exists lecture on public.reglages;
create policy lecture on public.reglages for select to authenticated
  using ((select (prive.moi()).id) is not null);

drop policy if exists lecture on public.types_chambre;
create policy lecture on public.types_chambre for select to authenticated
  using ((select (prive.moi()).id) is not null);

drop policy if exists lecture on public.chambres;
create policy lecture on public.chambres for select to authenticated
  using ((select (prive.moi()).id) is not null);

-- Personnes : sa propre ligne ; contrôleuse et direction voient tout le monde.
drop policy if exists lecture on public.personnes;
create policy lecture on public.personnes for select to authenticated
  using (
    id = (select (prive.moi()).id)
    or (select (prive.moi()).role) in ('controleuse', 'direction')
  );

-- Ménages : l'employé, les siens du jour ; la contrôleuse, tous ceux du jour ; la direction, tout.
drop policy if exists lecture on public.menages;
create policy lecture on public.menages for select to authenticated
  using (
    (select (prive.moi()).role) = 'direction'
    or (
      jour = (select public.aujourd_hui())
      and (
        (select (prive.moi()).role) = 'controleuse'
        or personne_id = (select (prive.moi()).id)
      )
    )
  );

-- Signalements : même découpage que les ménages (l'employé voit ses propres signalements du jour).
-- Pourquoi l'employé lit les siens : la maquette validée affiche le signalement sur sa ligne de chambre.
drop policy if exists lecture on public.signalements;
create policy lecture on public.signalements for select to authenticated
  using (
    (select (prive.moi()).role) = 'direction'
    or (
      jour = (select public.aujourd_hui())
      and (
        (select (prive.moi()).role) = 'controleuse'
        or personne_id = (select (prive.moi()).id)
      )
    )
  );

-- Notifications : celles adressées à soi ou à son rôle ; la direction voit tout.
drop policy if exists lecture on public.notifications;
create policy lecture on public.notifications for select to authenticated
  using (
    (select (prive.moi()).role) = 'direction'
    or pour_personne = (select (prive.moi()).id)
    or pour_role = (select (prive.moi()).role)
  );

drop policy if exists lecture on public.notifications_lues;
create policy lecture on public.notifications_lues for select to authenticated
  using (
    (select (prive.moi()).role) = 'direction'
    or personne_id = (select (prive.moi()).id)
  );

-- Direction seulement : préparation, journées, activité.
drop policy if exists lecture on public.preparation;
create policy lecture on public.preparation for select to authenticated
  using ((select (prive.moi()).role) = 'direction');

drop policy if exists lecture on public.journees;
create policy lecture on public.journees for select to authenticated
  using ((select (prive.moi()).role) = 'direction');

drop policy if exists lecture on public.activite;
create policy lecture on public.activite for select to authenticated
  using ((select (prive.moi()).role) = 'direction');

-- Temps réel (les changements suivent les mêmes règles de lecture) ------------
do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['menages', 'signalements', 'notifications', 'preparation', 'journees', 'chambres', 'activite']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end
$$;

-- ================================================================================================
-- Partie 3 · supabase/migrations/0003_tentatives.sql
-- ================================================================================================

-- RoomSignal · 0003 · Tentatives de connexion dans public, compte_id masqué
-- Fichier rejouable.

-- Tentatives de connexion ------------------------------------------------------
-- Déplacée de prive vers public : la fonction Edge `connexion` (supabase-js, clé de service)
-- ne joint que les schémas exposés. Elle reste fermée au navigateur : RLS sans aucune règle
-- et aucun droit pour anon ni authenticated ; seule la clé de service (service_role) y accède.
drop table if exists prive.tentatives_connexion;

create table if not exists public.tentatives_connexion (
  id       bigint generated always as identity primary key,
  appareil text,
  ip       text,
  cree_a   timestamptz not null default now()
);

create index if not exists tentatives_connexion_appareil_idx on public.tentatives_connexion (appareil, cree_a);
create index if not exists tentatives_connexion_ip_idx on public.tentatives_connexion (ip, cree_a);

alter table public.tentatives_connexion enable row level security;

revoke all on table public.tentatives_connexion from public, anon, authenticated;
revoke all on sequence public.tentatives_connexion_id_seq from public, anon, authenticated;
grant all on table public.tentatives_connexion to service_role;
grant usage, select on sequence public.tentatives_connexion_id_seq to service_role;

-- personnes : compte_id n'est plus lisible depuis le navigateur ------------------
-- Aucun rôle du site n'a besoin de l'identifiant du compte Auth.
revoke select on public.personnes from authenticated;
revoke select (id, prenom, role, active, compte_id, code_empreinte) on public.personnes from authenticated;
grant select (id, prenom, role, active) on public.personnes to authenticated;

-- ================================================================================================
-- Partie 4 · supabase/migrations/0004_premier_compte.sql
-- ================================================================================================

-- RoomSignal · 0004 · Premier compte de direction, à l'abri des appels simultanés
-- Fichier rejouable.

-- Appelée uniquement par la fonction Edge `personnes` (clé de service), action `premier_compte`.
-- Crée la première personne (rôle direction) seulement si `personnes` est vide.
-- Le verrou EXCLUSIVE sur la table fait attendre un second appel simultané : quand il passe,
-- la table n'est plus vide et il renvoie null. Deux premiers comptes sont donc impossibles.
-- security invoker : la fonction n'a aucun droit de plus que celui qui l'appelle (service_role).
create or replace function public.premier_compte(p_prenom text, p_empreinte text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  lock table public.personnes in exclusive mode;
  if exists (select 1 from public.personnes) then
    return null;
  end if;
  insert into public.personnes (prenom, role, code_empreinte)
  values (p_prenom, 'direction', p_empreinte)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.premier_compte(text, text) from public, anon, authenticated;
grant execute on function public.premier_compte(text, text) to service_role;

-- ================================================================================================
-- Partie 5 · supabase/migrations/0005_journee.sql
-- ================================================================================================

-- RoomSignal · 0005 · Actions de la journée (employé, contrôle, priorités)
-- Le navigateur n'écrit jamais dans une table : chaque action est une fonction « security definer »
-- qui vérifie elle-même le rôle et la propriété de la ligne. Fichier rejouable.
--
-- Codes d'erreur :
--   42501 : pas le droit (pas de session active, mauvais rôle, ligne d'une autre personne) ;
--   P0001 : refus métier (mauvais état, note hors 1..3, signalement vide…), message court en français.
-- Les actions de l'employé et du contrôle ne portent que sur les lignes du jour (aujourd_hui()).
-- Typographie des textes : apostrophe ’ et guillemets « … » avec espaces insécables.

-- Utilitaires internes (schéma prive, jamais exposé) ---------------------------------

-- Ajoute une ligne au journal d'activité du jour.
create or replace function prive.journal(p_texte text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activite (jour, texte) values (public.aujourd_hui(), p_texte);
$$;

-- Notification pour la direction et la contrôleuse (une ligne par rôle).
create or replace function prive.notifier_encadrement(p_texte text, p_chambre uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (texte, pour_role, chambre_id)
  values (p_texte, 'direction', p_chambre), (p_texte, 'controleuse', p_chambre);
$$;

revoke all on function prive.journal(text) from public, anon, authenticated;
revoke all on function prive.notifier_encadrement(text, uuid) from public, anon, authenticated;

-- Texte de la notification « toutes ses chambres ».
-- (utilisé par terminer et annuler_terminer : un seul endroit pour le texte)
create or replace function prive.texte_tout_termine(p_prenom text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_prenom || ' a terminé toutes ses chambres'
$$;
revoke all on function prive.texte_tout_termine(text) from public, anon, authenticated;

-- terminer ---------------------------------------------------------------------------
-- L'employé de la ligne. Idempotent : une ligne déjà terminée ou contrôlée ne change pas.
create or replace function public.terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    return;
  end if;

  update public.menages
  set statut = 'termine', termine_a = now(),
      reprise_motif = null, reprise_a = null, client_present_a = null
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(v_moi.prenom || ' a terminé la chambre ' || v_numero);

  if not exists (
    select 1 from public.menages
    where personne_id = v_moi.id and jour = v_m.jour and statut = 'afaire'
  ) then
    perform prive.notifier_encadrement(prive.texte_tout_termine(v_moi.prenom), null);
  end if;
end;
$$;

-- annuler_terminer -------------------------------------------------------------------
-- Le même employé, moins de 60 s après. Retire aussi l'activité et les notifications
-- « toutes ses chambres » créées par ce terminer (même transaction, donc même now()).
create or replace function public.annuler_terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'termine' then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_m.termine_a < now() - interval '60 seconds' then
    raise exception 'Trop tard pour annuler.' using errcode = 'P0001';
  end if;

  update public.menages set statut = 'afaire', termine_a = null where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  delete from public.activite
  where jour = v_m.jour and cree_a = v_m.termine_a
    and texte = v_moi.prenom || ' a terminé la chambre ' || v_numero;
  delete from public.notifications
  where cree_a = v_m.termine_a and pour_personne is null
    and texte = prive.texte_tout_termine(v_moi.prenom);
end;
$$;

-- client_present ---------------------------------------------------------------------
-- L'employé de la ligne, chambre à faire. Poser deux fois ne crée pas de seconde notification.
create or replace function public.client_present(p_menage uuid, p_present boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Cette chambre n’est plus à faire.' using errcode = 'P0001';
  end if;

  if coalesce(p_present, false) then
    if v_m.client_present_a is not null then
      return;
    end if;
    update public.menages set client_present_a = now() where id = p_menage;
    select numero into v_numero from public.chambres where id = v_m.chambre_id;
    perform prive.notifier_encadrement(
      'Client présent, chambre ' || v_numero || ' (' || v_moi.prenom || ')', v_m.chambre_id);
  else
    update public.menages set client_present_a = null where id = p_menage;
  end if;
end;
$$;

-- signaler ---------------------------------------------------------------------------
-- Employé ayant un ménage sur cette chambre aujourd'hui (quel que soit son état).
create or replace function public.signaler(p_chambre uuid, p_motifs text[], p_detail text, p_photo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jour date := public.aujourd_hui();
  v_motifs text[];
  v_photo text := nullif(btrim(p_photo), '');
  v_detail text := nullif(btrim(p_detail), '');
  v_numero text;
  v_texte text;
  v_id uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.menages
    where chambre_id = p_chambre and jour = v_jour and personne_id = v_moi.id
  ) then
    raise exception 'Cette chambre ne vous est pas attribuée aujourd’hui.' using errcode = '42501';
  end if;

  -- Motifs sans doublon, dans l'ordre donné.
  select coalesce(array_agg(m order by premier), '{}') into v_motifs
  from (
    select btrim(x) as m, min(i) as premier
    from unnest(coalesce(p_motifs, '{}')) with ordinality as t(x, i)
    where nullif(btrim(x), '') is not null
    group by btrim(x)
  ) s;

  if cardinality(v_motifs) = 0 and v_photo is null then
    raise exception 'Choisissez un motif ou ajoutez une photo.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_motifs) m
    where m <> all (coalesce((select r.motifs_signalement from public.reglages r where r.id), '{}'))
  ) then
    raise exception 'Motif inconnu.' using errcode = 'P0001';
  end if;

  insert into public.signalements (jour, chambre_id, personne_id, motifs, detail, photo_chemin)
  values (v_jour, p_chambre, v_moi.id, v_motifs, v_detail, v_photo)
  returning id into v_id;

  select numero into v_numero from public.chambres where id = p_chambre;
  v_texte := v_moi.prenom || ' signale '
    || case when cardinality(v_motifs) > 0
            then '«' || chr(160) || array_to_string(v_motifs, ', ') || chr(160) || '»'
            else 'un problème' end
    || ', chambre ' || v_numero
    || case when v_photo is not null then ' (photo jointe)' else '' end;
  perform prive.notifier_encadrement(v_texte, p_chambre);
  perform prive.journal(v_texte);
  return v_id;
end;
$$;

-- controler --------------------------------------------------------------------------
-- Contrôleuse ou direction. Rappelable pour modifier ; controle_a garde la première validation.
create or replace function public.controler(p_menage uuid, p_note int, p_commentaire text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if p_note is null or p_note not between 1 and 3 then
    raise exception 'La note va de 1 à 3.' using errcode = 'P0001';
  end if;

  update public.menages
  set statut = 'controle', controle_a = coalesce(controle_a, now()),
      note = p_note, commentaire = nullif(btrim(p_commentaire), '')
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(
    v_moi.prenom
    || case when v_m.statut = 'controle' then ' a modifié le contrôle de la chambre ' else ' a contrôlé la chambre ' end
    || v_numero || ' : ' || p_note || '/3');
end;
$$;

-- renvoyer ---------------------------------------------------------------------------
-- Contrôleuse ou direction. La chambre repart à faire, en tête de liste, avec son motif.
create or replace function public.renvoyer(p_menage uuid, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_motif text := nullif(btrim(p_motif), '');
  v_numero text;
  v_priorite int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_motif is null then
    raise exception 'Indiquez le motif.' using errcode = 'P0001';
  end if;

  -- Plus petite priorité de la personne ce jour-là, moins un : la chambre passe en tête.
  select coalesce(min(priorite), 1) - 1 into v_priorite
  from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and id <> p_menage;

  update public.menages
  set statut = 'afaire', reprise_motif = v_motif, reprise_a = now(), priorite = v_priorite,
      termine_a = null, controle_a = null, note = null, commentaire = null
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('Chambre ' || v_numero || ' à reprendre : ' || v_motif, v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a renvoyé la chambre ' || v_numero || ' : ' || v_motif);
end;
$$;

-- deplacer_priorite ------------------------------------------------------------------
-- Direction seulement. Renumérote 1..n les chambres à faire de la personne ce jour-là,
-- la chambre déplacée au rang p_rang (ramené entre 1 et n). L'ordre de départ est celui
-- de la vue menages_ordonnes (ce que voit la direction).
create or replace function public.deplacer_priorite(p_menage uuid, p_rang int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_n int;
  v_rang int;
  v_numero text;
  v_prenom text;
  v_debut_jour timestamptz;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Seules les chambres à faire se déplacent.' using errcode = 'P0001';
  end if;

  -- Verrouille toutes les chambres à faire de la personne (deux déplacements simultanés s'attendent).
  perform 1 from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire'
  for update;
  select count(*) into v_n from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire';
  v_rang := greatest(1, least(coalesce(p_rang, 1), v_n));

  update public.menages m
  set priorite = o.nouveau
  from (
    select id,
           case when id = p_menage then v_rang
                when rn >= v_rang then rn + 1
                else rn end as nouveau
    from (
      -- Les autres chambres à faire, numérotées dans l'ordre affiché, puis la chambre déplacée.
      select id,
             row_number() over (
               order by (reprise_a is null), reprise_a desc, (client_present_a is not null), priorite, id
             ) as rn
      from public.menages
      where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire' and id <> p_menage
      union all
      select p_menage, null
    ) r
  ) o
  where m.id = o.id;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  select prenom into v_prenom from public.personnes where id = v_m.personne_id;

  -- Une seule notification « ordre » par employé et par jour : la précédente est remplacée.
  v_debut_jour := v_m.jour::timestamp at time zone coalesce(
    (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
  delete from public.notifications
  where pour_personne = v_m.personne_id
    and cree_a >= v_debut_jour
    and texte like 'La direction a changé l’ordre de vos chambres%';
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('La direction a changé l’ordre de vos chambres : la ' || v_numero || ' passe en n° ' || v_rang,
          v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a placé la chambre ' || v_numero || ' en n° ' || v_rang || ' chez ' || v_prenom);
end;
$$;

-- Droits des fonctions publiques : authenticated seulement ----------------------------
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.client_present(uuid, boolean) from public, anon;
revoke all on function public.signaler(uuid, text[], text, text) from public, anon;
revoke all on function public.controler(uuid, int, text) from public, anon;
revoke all on function public.renvoyer(uuid, text) from public, anon;
revoke all on function public.deplacer_priorite(uuid, int) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.client_present(uuid, boolean) to authenticated;
grant execute on function public.signaler(uuid, text[], text, text) to authenticated;
grant execute on function public.controler(uuid, int, text) to authenticated;
grant execute on function public.renvoyer(uuid, text) to authenticated;
grant execute on function public.deplacer_priorite(uuid, int) to authenticated;

-- Vue menages_ordonnes ---------------------------------------------------------------
-- Les règles de lecture de menages s'appliquent à l'appelant (security_invoker).
-- rang, par personne et par jour : d'abord les chambres à faire — reprises en tête (la plus
-- récente d'abord), puis par priorite, les « client présent » à la fin des chambres à faire —
-- puis les chambres terminées ou contrôlées, la plus récemment terminée d'abord.
create or replace view public.menages_ordonnes
with (security_invoker = true)
as
select m.*,
       row_number() over (
         partition by m.personne_id, m.jour
         order by
           (m.statut <> 'afaire'),
           case when m.statut = 'afaire' then m.reprise_a is null end,
           case when m.statut = 'afaire' then m.reprise_a end desc nulls last,
           case when m.statut = 'afaire' then m.client_present_a is not null end,
           case when m.statut = 'afaire' then m.priorite end,
           m.termine_a desc nulls last,
           m.id
       )::int as rang
from public.menages m;

revoke all on public.menages_ordonnes from public, anon, authenticated;
grant select on public.menages_ordonnes to authenticated;

-- ================================================================================================
-- Partie 6 · supabase/migrations/0006_journee_corrections.sql
-- ================================================================================================

-- RoomSignal · 0006 · Actions de la journée : corrections après relecture
-- Remplace (create or replace) des fonctions et la vue de 0005. Fichier rejouable.
--
-- Changements :
--   • ordre : parmi les chambres à faire, par priorite seulement, « client présent » à la fin.
--     Une reprise passe en tête parce que renvoyer lui donne la plus petite priorité ;
--     la direction peut ensuite la déplacer comme les autres ;
--   • terminer n'efface plus reprise_motif, reprise_a, client_present_a (ils ne comptent que
--     tant que la ligne est à faire) : annuler_terminer rend l'état exact d'avant ;
--   • terminer / annuler_terminer : verrou par personne (dernière chambre sans course) ;
--   • deplacer_priorite : renumérote les chambres à faire hors « client présent », refuse de
--     déplacer une chambre « client présent », annonce le rang réellement obtenu, verrouille
--     les lignes dans un ordre fixe (pas d'interblocage) ;
--   • signaler : chemin de photo contrôlé, 10 motifs au plus, détail de 500 caractères au plus ;
--   • controler / renvoyer : commentaire et motif de 500 caractères au plus ;
--   • renvoyer efface aussi client_present_a (une présence d'avant le premier passage ne vaut plus).

-- terminer ---------------------------------------------------------------------------
create or replace function public.terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  -- Une action de fin à la fois par personne : deux « terminer » simultanés sur ses deux
  -- dernières chambres ne peuvent pas tous deux manquer la notification « toutes ses chambres ».
  perform 1 from public.personnes where id = v_moi.id for update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    return;
  end if;

  update public.menages set statut = 'termine', termine_a = now() where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(v_moi.prenom || ' a terminé la chambre ' || v_numero);

  if not exists (
    select 1 from public.menages
    where personne_id = v_moi.id and jour = v_m.jour and statut = 'afaire'
  ) then
    perform prive.notifier_encadrement(prive.texte_tout_termine(v_moi.prenom), null);
  end if;
end;
$$;

-- annuler_terminer -------------------------------------------------------------------
create or replace function public.annuler_terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  perform 1 from public.personnes where id = v_moi.id for update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'termine' then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_m.termine_a < now() - interval '60 seconds' then
    raise exception 'Trop tard pour annuler.' using errcode = 'P0001';
  end if;

  -- Reprise, client présent et priorité n'ont pas été touchés par terminer : l'état d'avant revient.
  update public.menages set statut = 'afaire', termine_a = null where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  delete from public.activite
  where jour = v_m.jour and cree_a = v_m.termine_a
    and texte = v_moi.prenom || ' a terminé la chambre ' || v_numero;
  delete from public.notifications
  where cree_a = v_m.termine_a and pour_personne is null
    and texte = prive.texte_tout_termine(v_moi.prenom);
end;
$$;

-- signaler ---------------------------------------------------------------------------
create or replace function public.signaler(p_chambre uuid, p_motifs text[], p_detail text, p_photo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jour date := public.aujourd_hui();
  v_motifs text[];
  v_photo text := nullif(btrim(p_photo), '');
  v_detail text := nullif(btrim(p_detail), '');
  v_numero text;
  v_texte text;
  v_id uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.menages
    where chambre_id = p_chambre and jour = v_jour and personne_id = v_moi.id
  ) then
    raise exception 'Cette chambre ne vous est pas attribuée aujourd’hui.' using errcode = '42501';
  end if;

  if coalesce(cardinality(p_motifs), 0) > 10 then
    raise exception '10 motifs au plus.' using errcode = 'P0001';
  end if;
  if char_length(v_detail) > 500 then
    raise exception 'Texte trop long (500 caractères au plus).' using errcode = 'P0001';
  end if;
  -- Chemin déposé par le site : AAAA-MM-JJ/<chambre>/<uuid>.jpg, du jour et de cette chambre.
  if v_photo is not null and v_photo !~ (
    '^' || to_char(v_jour, 'YYYY-MM-DD') || '/' || p_chambre::text || '/[0-9a-f-]{36}\.jpg$'
  ) then
    raise exception 'Photo invalide.' using errcode = 'P0001';
  end if;

  -- Motifs sans doublon, dans l'ordre donné.
  select coalesce(array_agg(m order by premier), '{}') into v_motifs
  from (
    select btrim(x) as m, min(i) as premier
    from unnest(coalesce(p_motifs, '{}')) with ordinality as t(x, i)
    where nullif(btrim(x), '') is not null
    group by btrim(x)
  ) s;

  if cardinality(v_motifs) = 0 and v_photo is null then
    raise exception 'Choisissez un motif ou ajoutez une photo.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_motifs) m
    where m <> all (coalesce((select r.motifs_signalement from public.reglages r where r.id), '{}'))
  ) then
    raise exception 'Motif inconnu.' using errcode = 'P0001';
  end if;

  insert into public.signalements (jour, chambre_id, personne_id, motifs, detail, photo_chemin)
  values (v_jour, p_chambre, v_moi.id, v_motifs, v_detail, v_photo)
  returning id into v_id;

  select numero into v_numero from public.chambres where id = p_chambre;
  v_texte := v_moi.prenom || ' signale '
    || case when cardinality(v_motifs) > 0
            then '«' || chr(160) || array_to_string(v_motifs, ', ') || chr(160) || '»'
            else 'un problème' end
    || ', chambre ' || v_numero
    || case when v_photo is not null then ' (photo jointe)' else '' end;
  perform prive.notifier_encadrement(v_texte, p_chambre);
  perform prive.journal(v_texte);
  return v_id;
end;
$$;

-- controler --------------------------------------------------------------------------
create or replace function public.controler(p_menage uuid, p_note int, p_commentaire text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_commentaire text := nullif(btrim(p_commentaire), '');
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if p_note is null or p_note not between 1 and 3 then
    raise exception 'La note va de 1 à 3.' using errcode = 'P0001';
  end if;
  if char_length(v_commentaire) > 500 then
    raise exception 'Texte trop long (500 caractères au plus).' using errcode = 'P0001';
  end if;

  update public.menages
  set statut = 'controle', controle_a = coalesce(controle_a, now()),
      note = p_note, commentaire = v_commentaire
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(
    v_moi.prenom
    || case when v_m.statut = 'controle' then ' a modifié le contrôle de la chambre ' else ' a contrôlé la chambre ' end
    || v_numero || ' : ' || p_note || '/3');
end;
$$;

-- renvoyer ---------------------------------------------------------------------------
create or replace function public.renvoyer(p_menage uuid, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_motif text := nullif(btrim(p_motif), '');
  v_numero text;
  v_priorite int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_motif is null then
    raise exception 'Indiquez le motif.' using errcode = 'P0001';
  end if;
  if char_length(v_motif) > 500 then
    raise exception 'Texte trop long (500 caractères au plus).' using errcode = 'P0001';
  end if;

  -- Plus petite priorité de la personne ce jour-là, moins un : la chambre passe en tête.
  select coalesce(min(priorite), 1) - 1 into v_priorite
  from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and id <> p_menage;

  update public.menages
  set statut = 'afaire', reprise_motif = v_motif, reprise_a = now(), priorite = v_priorite,
      termine_a = null, controle_a = null, note = null, commentaire = null, client_present_a = null
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('Chambre ' || v_numero || ' à reprendre : ' || v_motif, v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a renvoyé la chambre ' || v_numero || ' : ' || v_motif);
end;
$$;

-- deplacer_priorite ------------------------------------------------------------------
-- Direction seulement. Les chambres à faire de la personne ce jour-là, hors « client présent »,
-- sont renumérotées 1..n ; la chambre déplacée prend le rang p_rang (ramené entre 1 et n).
-- Les « client présent » restent après elles dans la vue : le rang annoncé est donc celui de la vue.
create or replace function public.deplacer_priorite(p_menage uuid, p_rang int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_personne uuid;
  v_jour date;
  v_m public.menages;
  v_n int;
  v_rang int;
  v_numero text;
  v_prenom text;
  v_debut_jour timestamptz;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;

  select personne_id, jour into v_personne, v_jour from public.menages where id = p_menage;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  -- Verrouille toutes les lignes à faire de la personne, toujours dans l'ordre des id :
  -- deux déplacements simultanés s'attendent au lieu de s'interbloquer.
  perform 1 from public.menages
  where personne_id = v_personne and jour = v_jour and statut = 'afaire'
  order by id
  for update;
  -- Lecture de la ligne après le verrou (état à jour).
  select * into v_m from public.menages where id = p_menage;

  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Seules les chambres à faire se déplacent.' using errcode = 'P0001';
  end if;
  if v_m.client_present_a is not null then
    raise exception 'Client présent : la chambre reste en fin de liste' using errcode = 'P0001';
  end if;

  select count(*) into v_n from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire' and client_present_a is null;
  v_rang := greatest(1, least(coalesce(p_rang, 1), v_n));

  update public.menages m
  set priorite = o.nouveau
  from (
    select id,
           case when id = p_menage then v_rang
                when rn >= v_rang then rn + 1
                else rn end as nouveau
    from (
      -- Les autres chambres à faire (hors « client présent »), dans l'ordre affiché, puis la chambre déplacée.
      select id, row_number() over (order by priorite, id) as rn
      from public.menages
      where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire'
        and client_present_a is null and id <> p_menage
      union all
      select p_menage, null
    ) r
  ) o
  where m.id = o.id;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  select prenom into v_prenom from public.personnes where id = v_m.personne_id;

  -- Une seule notification « ordre » par employé et par jour : la précédente est remplacée.
  v_debut_jour := v_m.jour::timestamp at time zone coalesce(
    (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
  delete from public.notifications
  where pour_personne = v_m.personne_id
    and cree_a >= v_debut_jour
    and texte like 'La direction a changé l’ordre de vos chambres%';
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('La direction a changé l’ordre de vos chambres : la ' || v_numero || ' passe en n° ' || v_rang,
          v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a placé la chambre ' || v_numero || ' en n° ' || v_rang || ' chez ' || v_prenom);
end;
$$;

-- Les droits d'exécution posés en 0005 restent (create or replace les garde) ; reposés par sûreté.
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.signaler(uuid, text[], text, text) from public, anon;
revoke all on function public.controler(uuid, int, text) from public, anon;
revoke all on function public.renvoyer(uuid, text) from public, anon;
revoke all on function public.deplacer_priorite(uuid, int) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.signaler(uuid, text[], text, text) to authenticated;
grant execute on function public.controler(uuid, int, text) to authenticated;
grant execute on function public.renvoyer(uuid, text) to authenticated;
grant execute on function public.deplacer_priorite(uuid, int) to authenticated;

-- Vue menages_ordonnes ---------------------------------------------------------------
-- rang, par personne et par jour : chambres à faire par priorite, les « client présent » à la fin ;
-- puis chambres terminées ou contrôlées, la plus récemment terminée d'abord.
-- reprise et client présent ne comptent que pour les chambres à faire.
create or replace view public.menages_ordonnes
with (security_invoker = true)
as
select m.*,
       row_number() over (
         partition by m.personne_id, m.jour
         order by
           (m.statut <> 'afaire'),
           case when m.statut = 'afaire' then m.client_present_a is not null end,
           case when m.statut = 'afaire' then m.priorite end,
           m.termine_a desc nulls last,
           m.id
       )::int as rang
from public.menages m;

revoke all on public.menages_ordonnes from public, anon, authenticated;
grant select on public.menages_ordonnes to authenticated;

-- ================================================================================================
-- Partie 7 · supabase/migrations/0007_reglages.sql
-- ================================================================================================

-- RoomSignal · 0007 · Réglages des chambres et des types (direction seulement)
-- Le navigateur n'écrit jamais dans une table : chaque réglage est une fonction « security definer »
-- qui vérifie elle-même le rôle. Fichier rejouable.
--
-- Codes d'erreur :
--   42501 : pas le droit (pas de session active, rôle autre que direction) ;
--   P0001 : refus métier, message court en français affiché tel quel par l'écran Réglages.
-- Une chambre n'est jamais effacée : on la retire (active = false) pour garder l'historique lisible.
-- Chaque appel tient dans une transaction : un refus ne laisse rien de créé à moitié.

-- Noms de type uniques sans tenir compte des majuscules (en plus de l'unicité exacte de 0001).
create unique index if not exists types_chambre_nom_minuscules on public.types_chambre (lower(nom));

-- creer_chambres ---------------------------------------------------------------------
-- Crée les chambres p_premier .. p_premier + p_nombre - 1 (numéro en texte).
-- Un numéro déjà actif est sauté ; une chambre retirée du même numéro est réactivée avec le type
-- et l'étage donnés, et compte comme créée. Renvoie le nombre de chambres créées ou réactivées.
create or replace function public.creer_chambres(p_nombre int, p_premier int, p_etage int, p_type uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_dernier bigint;
  v_n int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_nombre is null or p_nombre not between 1 and 200 then
    raise exception 'Entre 1 et 200 chambres à la fois.' using errcode = 'P0001';
  end if;
  if p_premier is null or p_premier < 1 then
    raise exception 'Le premier numéro doit être au moins 1.' using errcode = 'P0001';
  end if;
  v_dernier := p_premier::bigint + p_nombre - 1;
  if v_dernier > 9999 then
    raise exception 'Le dernier numéro ne peut pas dépasser 9999.' using errcode = 'P0001';
  end if;
  if p_etage is not null and p_etage not between -5 and 200 then
    raise exception 'L’étage va de -5 à 200.' using errcode = 'P0001';
  end if;
  -- Verrou partagé sur le type : une suppression simultanée attend la fin de l'appel.
  perform 1 from public.types_chambre where id = p_type for key share;
  if not found then
    raise exception 'Type de chambre inconnu.' using errcode = 'P0001';
  end if;

  begin
    with numeros as (
      select g::text as numero from generate_series(p_premier, v_dernier::int) g
    ),
    reactivees as (
      update public.chambres c
      set active = true, type_id = p_type, etage = p_etage
      from numeros n
      where c.numero = n.numero and not c.active
      returning 1
    ),
    creees as (
      insert into public.chambres (numero, etage, type_id)
      select n.numero, p_etage, p_type
      from numeros n
      where not exists (select 1 from public.chambres c where c.numero = n.numero)
      returning 1
    )
    select (select count(*) from reactivees) + (select count(*) from creees) into v_n;
  exception when unique_violation then
    -- Un autre appel a créé l'un de ces numéros au même instant : rien n'est gardé.
    raise exception 'Un de ces numéros vient d’être créé ailleurs : réessayez.' using errcode = 'P0001';
  end;
  return v_n;
end;
$$;

-- modifier_chambre -------------------------------------------------------------------
-- Change le type d'une chambre active.
create or replace function public.modifier_chambre(p_chambre uuid, p_type uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_c public.chambres;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  select * into v_c from public.chambres where id = p_chambre for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if not v_c.active then
    raise exception 'Cette chambre est retirée.' using errcode = 'P0001';
  end if;
  perform 1 from public.types_chambre where id = p_type for key share;
  if not found then
    raise exception 'Type de chambre inconnu.' using errcode = 'P0001';
  end if;
  update public.chambres set type_id = p_type where id = p_chambre;
end;
$$;

-- retirer_chambre --------------------------------------------------------------------
-- Passe la chambre à active = false (jamais effacée : l'historique reste lisible).
-- Refusé si la chambre est terminée ou contrôlée aujourd'hui. Son ménage « à faire » du jour et
-- ses préparations en attente (aujourd'hui et après) sont effacés. Retirer deux fois ne change rien.
create or replace function public.retirer_chambre(p_chambre uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_c public.chambres;
  v_jour date := public.aujourd_hui();
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  select * into v_c from public.chambres where id = p_chambre for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if not v_c.active then
    return;
  end if;
  -- Verrouille le ménage du jour : un « terminer » simultané attend, puis est vu ici.
  perform 1 from public.menages where chambre_id = p_chambre and jour = v_jour for update;
  if exists (
    select 1 from public.menages
    where chambre_id = p_chambre and jour = v_jour and statut in ('termine', 'controle')
  ) then
    raise exception 'Cette chambre a déjà été faite aujourd’hui : retirez-la demain.' using errcode = 'P0001';
  end if;

  delete from public.menages where chambre_id = p_chambre and jour = v_jour and statut = 'afaire';
  delete from public.preparation where chambre_id = p_chambre and jour >= v_jour;
  update public.chambres set active = false where id = p_chambre;
end;
$$;

-- ajouter_type -----------------------------------------------------------------------
-- Nom nettoyé des espaces autour, 1 à 40 caractères, unique sans tenir compte des majuscules.
create or replace function public.ajouter_type(p_nom text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_nom text := btrim(coalesce(p_nom, ''));
  v_id uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if v_nom = '' then
    raise exception 'Donnez un nom au type.' using errcode = 'P0001';
  end if;
  if char_length(v_nom) > 40 then
    raise exception 'Le nom du type fait 40 caractères au plus.' using errcode = 'P0001';
  end if;
  begin
    insert into public.types_chambre (nom) values (v_nom) returning id into v_id;
  exception when unique_violation then
    raise exception 'Ce type existe déjà.' using errcode = 'P0001';
  end;
  return v_id;
end;
$$;

-- supprimer_type ---------------------------------------------------------------------
-- Refusé si une chambre (active ou retirée) l'utilise : l'historique n'est jamais réécrit.
create or replace function public.supprimer_type(p_type uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  -- Verrou exclusif : un creer_chambres ou modifier_chambre simultané sur ce type attend.
  perform 1 from public.types_chambre where id = p_type for update;
  if not found then
    raise exception 'Type de chambre inconnu.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.chambres where type_id = p_type and active) then
    raise exception 'Ce type est utilisé par des chambres : changez-les d’abord.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.chambres where type_id = p_type) then
    raise exception 'Ce type reste attaché à des chambres retirées : il ne peut pas être supprimé.'
      using errcode = 'P0001';
  end if;
  delete from public.types_chambre where id = p_type;
end;
$$;

-- Droits : authenticated seulement ---------------------------------------------------
revoke all on function public.creer_chambres(int, int, int, uuid) from public, anon;
revoke all on function public.modifier_chambre(uuid, uuid) from public, anon;
revoke all on function public.retirer_chambre(uuid) from public, anon;
revoke all on function public.ajouter_type(text) from public, anon;
revoke all on function public.supprimer_type(uuid) from public, anon;
grant execute on function public.creer_chambres(int, int, int, uuid) to authenticated;
grant execute on function public.modifier_chambre(uuid, uuid) to authenticated;
grant execute on function public.retirer_chambre(uuid) to authenticated;
grant execute on function public.ajouter_type(text) to authenticated;
grant execute on function public.supprimer_type(uuid) to authenticated;

-- ================================================================================================
-- Partie 8 · supabase/migrations/0008_journee_verrous.sql
-- ================================================================================================

-- RoomSignal · 0008 · Actions de la journée : ordre des verrous (pas d'interblocage)
-- Remplace (create or replace) terminer, annuler_terminer, renvoyer, deplacer_priorite de 0006.
-- Fichier rejouable.
--
-- Règle : toute fonction qui termine ou réordonne les chambres d'une personne prend D'ABORD le
-- verrou de cette personne (ligne personnes, « for no key update »), PUIS les lignes menages.
--   • « for no key update » et pas « for update » : l'insertion d'une notification
--     pour_personne = cette personne prend un « for key share » (contrôle de clé étrangère),
--     compatible avec « no key update » mais pas avec « for update ». Avec « for update »,
--     terminer (personne verrouillée, attend une ligne menages) et deplacer_priorite / renvoyer
--     (ligne menages verrouillée, insère la notification) s'interbloquaient (40P01).
--   • même ordre partout (personne, puis lignes) : aucun cycle possible.
-- Les gardes d'entrée sont inchangées (session, rôle, propriété, jour) ; pour renvoyer et
-- deplacer_priorite elles portent sur la ligne relue après les verrous.

-- terminer ---------------------------------------------------------------------------
create or replace function public.terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  -- Verrou de la personne d'abord : deux « terminer » simultanés sur ses deux dernières chambres
  -- ne peuvent pas tous deux manquer la notification « toutes ses chambres ».
  perform 1 from public.personnes where id = v_moi.id for no key update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    return;
  end if;

  update public.menages set statut = 'termine', termine_a = now() where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(v_moi.prenom || ' a terminé la chambre ' || v_numero);

  if not exists (
    select 1 from public.menages
    where personne_id = v_moi.id and jour = v_m.jour and statut = 'afaire'
  ) then
    perform prive.notifier_encadrement(prive.texte_tout_termine(v_moi.prenom), null);
  end if;
end;
$$;

-- annuler_terminer -------------------------------------------------------------------
create or replace function public.annuler_terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  perform 1 from public.personnes where id = v_moi.id for no key update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found or v_m.personne_id <> v_moi.id then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'termine' then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_m.termine_a < now() - interval '60 seconds' then
    raise exception 'Trop tard pour annuler.' using errcode = 'P0001';
  end if;

  -- Reprise, client présent et priorité n'ont pas été touchés par terminer : l'état d'avant revient.
  update public.menages set statut = 'afaire', termine_a = null where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  delete from public.activite
  where jour = v_m.jour and cree_a = v_m.termine_a
    and texte = v_moi.prenom || ' a terminé la chambre ' || v_numero;
  delete from public.notifications
  where cree_a = v_m.termine_a and pour_personne is null
    and texte = prive.texte_tout_termine(v_moi.prenom);
end;
$$;

-- renvoyer ---------------------------------------------------------------------------
create or replace function public.renvoyer(p_menage uuid, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_personne uuid;
  v_m public.menages;
  v_motif text := nullif(btrim(p_motif), '');
  v_numero text;
  v_priorite int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;

  -- Employé de la ligne (lecture sans verrou), puis son verrou, puis la ligne relue et verrouillée.
  select personne_id into v_personne from public.menages where id = p_menage;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  perform 1 from public.personnes where id = v_personne for no key update;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.personne_id <> v_personne then
    raise exception 'La chambre a changé de personne, réessayez.' using errcode = 'P0001';
  end if;

  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_motif is null then
    raise exception 'Indiquez le motif.' using errcode = 'P0001';
  end if;
  if char_length(v_motif) > 500 then
    raise exception 'Texte trop long (500 caractères au plus).' using errcode = 'P0001';
  end if;

  -- Plus petite priorité de la personne ce jour-là, moins un : la chambre passe en tête.
  select coalesce(min(priorite), 1) - 1 into v_priorite
  from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and id <> p_menage;

  update public.menages
  set statut = 'afaire', reprise_motif = v_motif, reprise_a = now(), priorite = v_priorite,
      termine_a = null, controle_a = null, note = null, commentaire = null, client_present_a = null
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('Chambre ' || v_numero || ' à reprendre : ' || v_motif, v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a renvoyé la chambre ' || v_numero || ' : ' || v_motif);
end;
$$;

-- deplacer_priorite ------------------------------------------------------------------
create or replace function public.deplacer_priorite(p_menage uuid, p_rang int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_personne uuid;
  v_jour date;
  v_m public.menages;
  v_n int;
  v_rang int;
  v_numero text;
  v_prenom text;
  v_debut_jour timestamptz;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;

  -- Employé de la ligne (lecture sans verrou), puis son verrou, puis ses lignes à faire
  -- (toujours dans l'ordre des id), puis la ligne relue.
  select personne_id, jour into v_personne, v_jour from public.menages where id = p_menage;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  perform 1 from public.personnes where id = v_personne for no key update;
  perform 1 from public.menages
  where personne_id = v_personne and jour = v_jour and statut = 'afaire'
  order by id
  for update;
  select * into v_m from public.menages where id = p_menage;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.personne_id <> v_personne or v_m.jour <> v_jour then
    raise exception 'La chambre a changé de personne, réessayez.' using errcode = 'P0001';
  end if;

  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Seules les chambres à faire se déplacent.' using errcode = 'P0001';
  end if;
  if v_m.client_present_a is not null then
    raise exception 'Client présent : la chambre reste en fin de liste' using errcode = 'P0001';
  end if;

  select count(*) into v_n from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire' and client_present_a is null;
  v_rang := greatest(1, least(coalesce(p_rang, 1), v_n));

  update public.menages m
  set priorite = o.nouveau
  from (
    select id,
           case when id = p_menage then v_rang
                when rn >= v_rang then rn + 1
                else rn end as nouveau
    from (
      -- Les autres chambres à faire (hors « client présent »), dans l'ordre affiché, puis la chambre déplacée.
      select id, row_number() over (order by priorite, id) as rn
      from public.menages
      where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire'
        and client_present_a is null and id <> p_menage
      union all
      select p_menage, null
    ) r
  ) o
  where m.id = o.id;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  select prenom into v_prenom from public.personnes where id = v_m.personne_id;

  -- Une seule notification « ordre » par employé et par jour : la précédente est remplacée.
  v_debut_jour := v_m.jour::timestamp at time zone coalesce(
    (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
  delete from public.notifications
  where pour_personne = v_m.personne_id
    and cree_a >= v_debut_jour
    and texte like 'La direction a changé l’ordre de vos chambres%';
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('La direction a changé l’ordre de vos chambres : la ' || v_numero || ' passe en n° ' || v_rang,
          v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a placé la chambre ' || v_numero || ' en n° ' || v_rang || ' chez ' || v_prenom);
end;
$$;

-- Droits (create or replace les garde ; reposés par sûreté) ---------------------------
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.renvoyer(uuid, text) from public, anon;
revoke all on function public.deplacer_priorite(uuid, int) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.renvoyer(uuid, text) to authenticated;
grant execute on function public.deplacer_priorite(uuid, int) to authenticated;

-- ================================================================================================
-- Partie 9 · supabase/migrations/0009_preparation.sql
-- ================================================================================================

-- RoomSignal · 0009 · Préparer la journée, envoi groupé, reprise de la veille (direction seulement)
-- La direction prépare la liste d'un jour en BROUILLON (table preparation), puis l'envoie d'un coup
-- au personnel (table menages). Le navigateur n'écrit jamais dans une table. Fichier rejouable.
--
-- Codes d'erreur :
--   42501 : pas le droit (pas de session active, rôle autre que direction) ;
--   P0001 : refus métier, message court en français affiché tel quel par l'écran Préparer.
--
-- Verrous (aucun interblocage avec les actions de la journée) :
--   1. verrou consultatif de transaction propre au jour (prive.verrou_preparation), pris EN PREMIER
--      par preparer, annuler_preparation et envoyer_preparation, et par aucune autre fonction.
--      Il range les préparations et les envois d'un même jour l'un après l'autre : un brouillon
--      écrit pendant un envoi ne peut pas être effacé par cet envoi sans avoir été appliqué.
--      Comme aucune fonction ne le demande en tenant déjà un autre verrou, il ne peut pas fermer
--      de cycle. (Choisi plutôt qu'un « for update » sur journees : la ligne du jour n'existe pas
--      toujours, et il aurait fallu la créer avant de la verrouiller, après les personnes.)
--   2. envoyer_preparation prend ensuite, comme terminer / renvoyer / deplacer_priorite :
--      les personnes concernées (« for no key update », par id croissant), PUIS les chambres actives
--      (« for key share », compatible avec les insertions de notifications et de signalements),
--      PUIS les lignes menages du jour (« for update », par id croissant).
--      terminer, annuler_terminer, renvoyer, deplacer_priorite : personne puis lignes, même ordre.
--      controler, client_present : une seule ligne menages, sans rien attendre d'autre que l'envoi
--      ne tienne de façon incompatible. retirer_chambre : chambre (« for update ») puis sa ligne
--      menages ; l'envoi prend la chambre avant les lignes, donc pas de cycle non plus.

-- Verrou du jour ---------------------------------------------------------------------
create or replace function prive.verrou_preparation(p_jour date)
returns void
language sql
set search_path = ''
as $$
  -- Deux clés : une constante propre à la préparation, et le numéro du jour.
  select pg_advisory_xact_lock(hashtext('roomsignal.preparation'), p_jour - date '2000-01-01');
$$;
revoke all on function prive.verrou_preparation(date) from public, anon, authenticated;

-- Proposition d'un jour (sans contrôle de rôle : interne) ---------------------------
-- Pour chaque chambre active, dans l'ordre d'affichage (étage, vide en dernier, puis numéro naturel :
-- les numéros entiers par valeur, puis les autres par texte) :
--   1. une ligne en attente dans preparation pour ce jour → son contenu, en_attente = true ;
--   2. sinon, jour déjà envoyé → la ligne menages (ou rien), en_attente = false ;
--   3. sinon, reprise du dernier jour envoyé avant p_jour : recouche → recouche avec la même personne
--      (aucune si elle n'est plus active), départ ou pas de ligne → rien ; en_attente = true ;
--   4. sinon (aucun jour envoyé avant) → rien, sans personne, en_attente = true.
create or replace function prive.proposition(p_jour date)
returns table (chambre_id uuid, choix public.choix_menage, personne_id uuid, en_attente boolean, rang bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with envoi as (
    select
      exists (select 1 from public.journees j where j.jour = p_jour and j.envoyee_a is not null) as envoye,
      (select max(j.jour) from public.journees j where j.jour < p_jour and j.envoyee_a is not null) as veille
  ),
  salles as (
    select c.id,
           row_number() over (
             order by c.etage nulls last,
                      (c.numero !~ '^[0-9]{1,18}$'),
                      case when c.numero ~ '^[0-9]{1,18}$' then c.numero::bigint end,
                      c.numero
           ) as rang
    from public.chambres c
    where c.active
  )
  select
    s.id,
    case
      when p.chambre_id is not null then p.choix
      when e.envoye then coalesce(m.type::text::public.choix_menage, 'rien')
      when v.type = 'recouche' then 'recouche'::public.choix_menage
      else 'rien'::public.choix_menage
    end,
    case
      when p.chambre_id is not null then p.personne_id
      when e.envoye then m.personne_id
      when v.type = 'recouche' and vp.active and vp.role = 'employe' then v.personne_id
      else null
    end,
    (p.chambre_id is not null or not e.envoye),
    s.rang
  from salles s
  cross join envoi e
  left join public.preparation p on p.jour = p_jour and p.chambre_id = s.id
  left join public.menages m on e.envoye and m.jour = p_jour and m.chambre_id = s.id
  left join public.menages v on not e.envoye and v.jour = e.veille and v.chambre_id = s.id
  left join public.personnes vp on vp.id = v.personne_id
  order by s.rang
$$;
revoke all on function prive.proposition(date) from public, anon, authenticated;

-- preparation_du_jour ----------------------------------------------------------------
-- Ce que l'écran Préparer affiche pour p_jour. en_attente = true : la ligne n'est pas encore
-- chez le personnel (brouillon, ou jour jamais envoyé) ; false : c'est exactement menages.
create or replace function public.preparation_du_jour(p_jour date)
returns table (chambre_id uuid, choix public.choix_menage, personne_id uuid, en_attente boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  return query
    select pr.chambre_id, pr.choix, pr.personne_id, pr.en_attente
    from prive.proposition(p_jour) pr
    order by pr.rang;
end;
$$;

-- preparer ---------------------------------------------------------------------------
-- Écrit (ou efface) la ligne en attente d'une chambre pour un jour à venir ou aujourd'hui.
-- Départ / recouche : personne active de rôle employé, ou aucune (l'envoi refusera alors).
-- Rien : la personne est ignorée. Une chambre déjà terminée ou contrôlée ne change ni de type
-- ni de personne et ne passe pas à rien. Jour déjà envoyé : si le choix redonne exactement
-- menages, la ligne en attente est effacée au lieu d'être gardée.
create or replace function public.preparer(p_jour date, p_chambre uuid, p_choix public.choix_menage, p_personne uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_c public.chambres;
  v_m public.menages;
  v_personne uuid := case when p_choix = 'rien' then null else p_personne end;
  v_identique boolean;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour < public.aujourd_hui() then
    raise exception 'Ce jour est passé : il ne se prépare plus.' using errcode = 'P0001';
  end if;
  if p_choix is null then
    raise exception 'Choisissez départ, recouche ou rien.' using errcode = 'P0001';
  end if;

  perform prive.verrou_preparation(p_jour);

  -- Verrou partagé sur la chambre : un retrait simultané attend la fin de l'appel.
  select * into v_c from public.chambres where id = p_chambre for key share;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if not v_c.active then
    raise exception 'Cette chambre est retirée.' using errcode = 'P0001';
  end if;
  if v_personne is not null and not exists (
    select 1 from public.personnes where id = v_personne and active and role = 'employe'
  ) then
    raise exception 'Cette personne ne peut pas recevoir de chambre.' using errcode = 'P0001';
  end if;

  select * into v_m from public.menages where jour = p_jour and chambre_id = p_chambre;
  if found and v_m.statut in ('termine', 'controle')
     and (p_choix::text <> v_m.type::text or v_personne is distinct from v_m.personne_id) then
    raise exception 'La chambre % est déjà faite : elle reste telle quelle.', v_c.numero using errcode = 'P0001';
  end if;

  -- Jour déjà envoyé : un choix identique à menages n'est pas une attente.
  if exists (select 1 from public.journees where jour = p_jour and envoyee_a is not null) then
    if v_m.id is not null then
      v_identique := p_choix::text = v_m.type::text and v_personne is not distinct from v_m.personne_id;
    else
      v_identique := p_choix = 'rien';
    end if;
    if v_identique then
      delete from public.preparation where jour = p_jour and chambre_id = p_chambre;
      return;
    end if;
  end if;

  insert into public.preparation (jour, chambre_id, choix, personne_id)
  values (p_jour, p_chambre, p_choix, v_personne)
  on conflict (jour, chambre_id) do update set choix = excluded.choix, personne_id = excluded.personne_id;
end;
$$;

-- annuler_preparation ----------------------------------------------------------------
-- Efface toutes les lignes en attente du jour. Jour jamais envoyé : on revient à la reprise de la veille.
create or replace function public.annuler_preparation(p_jour date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  perform prive.verrou_preparation(p_jour);
  delete from public.preparation where jour = p_jour;
end;
$$;

-- envoyer_preparation ----------------------------------------------------------------
-- Applique preparation_du_jour(p_jour) à menages, en une transaction (un refus n'applique rien) :
--   • une ligne terminée ou contrôlée n'est jamais effacée, réattribuée ni changée de type ;
--   • rien efface la ligne à faire ;
--   • ligne à faire réattribuée : seule la personne change, placée après les lignes de la nouvelle
--     personne ; type changé : seul le type change ;
--   • nouvelles lignes (et lignes réattribuées) : après les lignes de la personne, départs avant
--     recouches, puis ordre des chambres ;
--   • vide preparation pour ce jour, pose journees.envoyee_a ;
--   • aujourd'hui : une notification par personne active dont la liste a changé (la précédente
--     notification de liste du jour est remplacée) ; renvoie leur nombre. Jour futur : 0.
create or replace function public.envoyer_preparation(p_jour date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_aujourdhui date := public.aujourd_hui();
  v_premier boolean;
  v_r record;
  v_ordre uuid[] := '{}';      -- lignes à placer (nouvelles ou réattribuées), dans l'ordre des chambres
  v_touchees uuid[] := '{}';   -- personnes dont la liste change
  v_id uuid;
  v_n int;
  v_prevenues int := 0;
  v_debut_jour timestamptz;
  v_personne uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour < v_aujourdhui then
    raise exception 'Ce jour est passé : il ne se prépare plus.' using errcode = 'P0001';
  end if;

  -- 1. Verrou du jour (voir en tête du fichier).
  perform prive.verrou_preparation(p_jour);

  v_premier := not exists (select 1 from public.journees where jour = p_jour and envoyee_a is not null);

  -- 2. Personnes concernées : celles des lignes du jour et celles de la proposition. Seul un envoi
  --    (rangé derrière le verrou du jour) change ces ensembles ; la liste lue ici est donc complète.
  perform 1 from public.personnes
  where id in (
    select m.personne_id from public.menages m where m.jour = p_jour
    union
    select pr.personne_id from prive.proposition(p_jour) pr where pr.personne_id is not null
  )
  order by id
  for no key update;

  -- 3. Chambres actives (un retrait simultané attend ; une chambre retirée juste avant est exclue).
  perform 1 from public.chambres where active order by id for key share;

  -- 4. Lignes du jour : leur statut lu ensuite est définitif jusqu'à la fin de l'envoi.
  perform 1 from public.menages where jour = p_jour order by id for update;

  for v_r in
    select pr.chambre_id, pr.choix, pr.personne_id, c.numero,
           m.id as m_id, m.type as m_type, m.personne_id as m_personne, m.statut as m_statut,
           p.active as p_active, p.role as p_role
    from prive.proposition(p_jour) pr
    join public.chambres c on c.id = pr.chambre_id
    left join public.menages m on m.jour = p_jour and m.chambre_id = pr.chambre_id
    left join public.personnes p on p.id = pr.personne_id
    order by pr.rang
  loop
    -- Ligne déjà faite : jamais touchée (course avec terminer).
    if v_r.m_id is not null and v_r.m_statut <> 'afaire' then
      continue;
    end if;

    if v_r.choix = 'rien' then
      if v_r.m_id is not null then
        delete from public.menages where id = v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne;
      end if;
      continue;
    end if;

    -- Départ ou recouche, sans changement : rien à faire.
    if v_r.m_id is not null and v_r.m_type::text = v_r.choix::text and v_r.m_personne = v_r.personne_id then
      continue;
    end if;

    if v_r.personne_id is null then
      raise exception 'La chambre % n’a personne : choisissez qui la fait.', v_r.numero using errcode = 'P0001';
    end if;
    if not coalesce(v_r.p_active, false) or v_r.p_role <> 'employe' then
      raise exception 'La personne prévue pour la chambre % n’est plus active.', v_r.numero using errcode = 'P0001';
    end if;

    if v_r.m_id is null then
      insert into public.menages (jour, chambre_id, type, personne_id)
      values (p_jour, v_r.chambre_id, v_r.choix::text::public.type_menage, v_r.personne_id)
      returning id into v_id;
      v_ordre := v_ordre || v_id;
      v_touchees := v_touchees || v_r.personne_id;
    else
      if v_r.m_personne <> v_r.personne_id then
        update public.menages set personne_id = v_r.personne_id where id = v_r.m_id;
        v_ordre := v_ordre || v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne || v_r.personne_id;
      end if;
      if v_r.m_type::text <> v_r.choix::text then
        update public.menages set type = v_r.choix::text::public.type_menage where id = v_r.m_id;
        v_touchees := v_touchees || v_r.personne_id;
      end if;
    end if;
  end loop;

  -- Priorités des lignes placées : après les autres lignes de la personne ce jour-là,
  -- départs d'abord, puis ordre des chambres.
  update public.menages m
  set priorite = o.base + o.rn
  from (
    select n.id,
           row_number() over (
             partition by n.personne_id
             order by (n.type = 'recouche'), array_position(v_ordre, n.id)
           ) as rn,
           coalesce((
             select max(x.priorite) from public.menages x
             where x.jour = p_jour and x.personne_id = n.personne_id and x.id <> all (v_ordre)
           ), 0) as base
    from public.menages n
    where n.id = any (v_ordre)
  ) o
  where m.id = o.id;

  delete from public.preparation where jour = p_jour;
  insert into public.journees (jour, envoyee_a) values (p_jour, now())
  on conflict (jour) do update set envoyee_a = excluded.envoyee_a;

  if p_jour = v_aujourdhui then
    v_debut_jour := p_jour::timestamp at time zone coalesce(
      (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
    for v_personne in
      select distinct t.id from unnest(v_touchees) t(id)
      join public.personnes p on p.id = t.id and p.active
      order by t.id
    loop
      select count(*) into v_n from public.menages
      where jour = p_jour and personne_id = v_personne and statut = 'afaire';
      -- Une seule notification de liste par personne et par jour : la précédente est remplacée.
      delete from public.notifications
      where pour_personne = v_personne
        and cree_a >= v_debut_jour
        and (texte like 'Votre liste du jour est prête%' or texte like 'La direction a mis votre liste à jour%');
      insert into public.notifications (texte, pour_personne)
      values (
        case when v_premier then 'Votre liste du jour est prête : ' else 'La direction a mis votre liste à jour : ' end
          || v_n || case when v_n < 2 then ' chambre à faire' else ' chambres à faire' end,
        v_personne);
      v_prevenues := v_prevenues + 1;
    end loop;
    perform prive.journal('La direction a envoyé la liste du jour');
  else
    perform prive.journal('La direction a préparé la liste du ' || to_char(p_jour, 'DD/MM'));
  end if;

  return v_prevenues;
end;
$$;

-- Droits : authenticated seulement ---------------------------------------------------
revoke all on function public.preparation_du_jour(date) from public, anon;
revoke all on function public.preparer(date, uuid, public.choix_menage, uuid) from public, anon;
revoke all on function public.annuler_preparation(date) from public, anon;
revoke all on function public.envoyer_preparation(date) from public, anon;
grant execute on function public.preparation_du_jour(date) to authenticated;
grant execute on function public.preparer(date, uuid, public.choix_menage, uuid) to authenticated;
grant execute on function public.annuler_preparation(date) to authenticated;
grant execute on function public.envoyer_preparation(date) to authenticated;

-- ================================================================================================
-- Partie 10 · supabase/migrations/0010_preparation_corrections.sql
-- ================================================================================================

-- RoomSignal · 0010 · Préparation : corrections après revue (remplace des fonctions de 0007 et 0009).
-- Fichier rejouable (create or replace ; droits reposés à la fin).
--
--  1. Lignes orphelines : une chambre retirée après l'envoi d'un jour futur gardait sa ligne ce jour-là.
--     retirer_chambre efface désormais les lignes « à faire » de la chambre pour aujourd'hui ET les jours
--     suivants ; envoyer_preparation efface aussi les lignes « à faire » du jour dont la chambre est retirée.
--  2. Pas plus de 60 jours à l'avance (les quatre fonctions de préparation).
--  3. Un envoi qui ne change rien sur un jour déjà envoyé n'écrit rien (ni activité, ni heure, ni notification).
--  4. Liste vide après envoi : « Vous n’avez plus de chambre à faire aujourd’hui ».
--  5. Jour envoyé : une ligne « à faire » d'une personne désactivée est proposée sans personne, en attente.
--
-- Verrous (complète l'en-tête de 0009) :
--   • retirer_chambre verrouille la chambre en « for no key update » (et plus « for update ») :
--     compatible avec le « key share » pris par client_present / signaler / renvoyer quand ils insèrent
--     une notification portant chambre_id en tenant une ligne menages (plus d'interblocage possible).
--   • envoyer_preparation et preparer verrouillent les chambres en « for share » (et plus « key share ») :
--     « for share » est compatible avec « key share » (notifications) mais PAS avec « no key update »,
--     donc un retrait et un envoi (ou une préparation) de la même chambre passent l'un après l'autre :
--     retrait d'abord → l'envoi ne voit plus la chambre ; envoi d'abord → le retrait attend sa fin, puis
--     voit et efface les lignes que l'envoi vient de créer.
--   • Ordre inchangé : verrou du jour → personnes → chambres → lignes menages pour l'envoi ;
--     chambre → lignes menages pour le retrait. L'envoi ne tient aucune ligne menages quand il attend une
--     chambre ; le retrait n'attend jamais une personne : pas de cycle.

-- Bornes du jour ---------------------------------------------------------------------
-- Jour manquant ou plus de 60 jours après aujourd'hui : refus. (Le jour passé est vérifié à part,
-- seulement par preparer et envoyer_preparation.)
create or replace function prive.verifier_jour(p_jour date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour > public.aujourd_hui() + 60 then
    raise exception 'On ne peut pas préparer plus de 60 jours à l’avance.' using errcode = 'P0001';
  end if;
end;
$$;
revoke all on function prive.verifier_jour(date) from public, anon, authenticated;

-- Proposition d'un jour (interne) ------------------------------------------------------
-- Comme 0009, sauf l'étape 2 : sur un jour envoyé, une ligne « à faire » dont la personne n'est plus
-- active (ou plus employée) est proposée sans personne et en attente (à réattribuer). Une ligne
-- terminée ou contrôlée garde sa personne et reste hors attente.
create or replace function prive.proposition(p_jour date)
returns table (chambre_id uuid, choix public.choix_menage, personne_id uuid, en_attente boolean, rang bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with envoi as (
    select
      exists (select 1 from public.journees j where j.jour = p_jour and j.envoyee_a is not null) as envoye,
      (select max(j.jour) from public.journees j where j.jour < p_jour and j.envoyee_a is not null) as veille
  ),
  salles as (
    select c.id,
           row_number() over (
             order by c.etage nulls last,
                      (c.numero !~ '^[0-9]{1,18}$'),
                      case when c.numero ~ '^[0-9]{1,18}$' then c.numero::bigint end,
                      c.numero
           ) as rang
    from public.chambres c
    where c.active
  )
  select
    s.id,
    case
      when p.chambre_id is not null then p.choix
      when e.envoye then coalesce(m.type::text::public.choix_menage, 'rien')
      when v.type = 'recouche' then 'recouche'::public.choix_menage
      else 'rien'::public.choix_menage
    end,
    case
      when p.chambre_id is not null then p.personne_id
      when e.envoye and m.statut = 'afaire' and not (mp.active and mp.role = 'employe') then null
      when e.envoye then m.personne_id
      when v.type = 'recouche' and vp.active and vp.role = 'employe' then v.personne_id
      else null
    end,
    (p.chambre_id is not null
      or not e.envoye
      or coalesce(m.statut = 'afaire' and not (mp.active and mp.role = 'employe'), false)),
    s.rang
  from salles s
  cross join envoi e
  left join public.preparation p on p.jour = p_jour and p.chambre_id = s.id
  left join public.menages m on e.envoye and m.jour = p_jour and m.chambre_id = s.id
  left join public.personnes mp on mp.id = m.personne_id
  left join public.menages v on not e.envoye and v.jour = e.veille and v.chambre_id = s.id
  left join public.personnes vp on vp.id = v.personne_id
  order by s.rang
$$;
revoke all on function prive.proposition(date) from public, anon, authenticated;

-- preparation_du_jour ----------------------------------------------------------------
create or replace function public.preparation_du_jour(p_jour date)
returns table (chambre_id uuid, choix public.choix_menage, personne_id uuid, en_attente boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  perform prive.verifier_jour(p_jour);
  return query
    select pr.chambre_id, pr.choix, pr.personne_id, pr.en_attente
    from prive.proposition(p_jour) pr
    order by pr.rang;
end;
$$;

-- preparer ---------------------------------------------------------------------------
-- Comme 0009, plus la borne des 60 jours et un verrou « for share » sur la chambre (voir en-tête).
create or replace function public.preparer(p_jour date, p_chambre uuid, p_choix public.choix_menage, p_personne uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_c public.chambres;
  v_m public.menages;
  v_personne uuid := case when p_choix = 'rien' then null else p_personne end;
  v_identique boolean;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour < public.aujourd_hui() then
    raise exception 'Ce jour est passé : il ne se prépare plus.' using errcode = 'P0001';
  end if;
  perform prive.verifier_jour(p_jour);
  if p_choix is null then
    raise exception 'Choisissez départ, recouche ou rien.' using errcode = 'P0001';
  end if;

  perform prive.verrou_preparation(p_jour);

  select * into v_c from public.chambres where id = p_chambre for share;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if not v_c.active then
    raise exception 'Cette chambre est retirée.' using errcode = 'P0001';
  end if;
  if v_personne is not null and not exists (
    select 1 from public.personnes where id = v_personne and active and role = 'employe'
  ) then
    raise exception 'Cette personne ne peut pas recevoir de chambre.' using errcode = 'P0001';
  end if;

  select * into v_m from public.menages where jour = p_jour and chambre_id = p_chambre;
  if found and v_m.statut in ('termine', 'controle')
     and (p_choix::text <> v_m.type::text or v_personne is distinct from v_m.personne_id) then
    raise exception 'La chambre % est déjà faite : elle reste telle quelle.', v_c.numero using errcode = 'P0001';
  end if;

  -- Jour déjà envoyé : un choix identique à menages n'est pas une attente.
  if exists (select 1 from public.journees where jour = p_jour and envoyee_a is not null) then
    if v_m.id is not null then
      v_identique := p_choix::text = v_m.type::text and v_personne is not distinct from v_m.personne_id;
    else
      v_identique := p_choix = 'rien';
    end if;
    if v_identique then
      delete from public.preparation where jour = p_jour and chambre_id = p_chambre;
      return;
    end if;
  end if;

  insert into public.preparation (jour, chambre_id, choix, personne_id)
  values (p_jour, p_chambre, p_choix, v_personne)
  on conflict (jour, chambre_id) do update set choix = excluded.choix, personne_id = excluded.personne_id;
end;
$$;

-- annuler_preparation ----------------------------------------------------------------
create or replace function public.annuler_preparation(p_jour date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  perform prive.verifier_jour(p_jour);
  perform prive.verrou_preparation(p_jour);
  delete from public.preparation where jour = p_jour;
end;
$$;

-- envoyer_preparation ----------------------------------------------------------------
-- Comme 0009, plus :
--   • efface les lignes « à faire » du jour dont la chambre est retirée (la personne est prévenue) ;
--   • jour déjà envoyé et aucune ligne changée : efface les attentes restantes (toutes sans effet),
--     n'écrit rien d'autre et renvoie 0 ;
--   • liste vide après l'envoi : « Vous n’avez plus de chambre à faire aujourd’hui ».
create or replace function public.envoyer_preparation(p_jour date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_aujourdhui date := public.aujourd_hui();
  v_premier boolean;
  v_r record;
  v_ordre uuid[] := '{}';      -- lignes à placer (nouvelles ou réattribuées), dans l'ordre des chambres
  v_touchees uuid[] := '{}';   -- personnes dont la liste change
  v_change boolean := false;   -- au moins une ligne menages écrite ou effacée
  v_id uuid;
  v_n int;
  v_prevenues int := 0;
  v_debut_jour timestamptz;
  v_personne uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour < v_aujourdhui then
    raise exception 'Ce jour est passé : il ne se prépare plus.' using errcode = 'P0001';
  end if;
  perform prive.verifier_jour(p_jour);

  -- 1. Verrou du jour.
  perform prive.verrou_preparation(p_jour);

  v_premier := not exists (select 1 from public.journees where jour = p_jour and envoyee_a is not null);

  -- 2. Personnes concernées (lignes du jour ∪ proposition), par id croissant.
  perform 1 from public.personnes
  where id in (
    select m.personne_id from public.menages m where m.jour = p_jour
    union
    select pr.personne_id from prive.proposition(p_jour) pr where pr.personne_id is not null
  )
  order by id
  for no key update;

  -- 3. Chambres actives, « for share » : un retrait simultané passe avant ou après, jamais pendant.
  perform 1 from public.chambres where active order by id for share;

  -- 4. Lignes du jour.
  perform 1 from public.menages where jour = p_jour order by id for update;

  -- 5. Lignes « à faire » orphelines (chambre retirée après un envoi) : effacées.
  for v_r in
    delete from public.menages m
    using public.chambres c
    where m.jour = p_jour and m.statut = 'afaire' and c.id = m.chambre_id and not c.active
    returning m.personne_id
  loop
    v_touchees := v_touchees || v_r.personne_id;
    v_change := true;
  end loop;

  for v_r in
    select pr.chambre_id, pr.choix, pr.personne_id, c.numero,
           m.id as m_id, m.type as m_type, m.personne_id as m_personne, m.statut as m_statut,
           p.active as p_active, p.role as p_role
    from prive.proposition(p_jour) pr
    join public.chambres c on c.id = pr.chambre_id
    left join public.menages m on m.jour = p_jour and m.chambre_id = pr.chambre_id
    left join public.personnes p on p.id = pr.personne_id
    order by pr.rang
  loop
    -- Ligne déjà faite : jamais touchée (course avec terminer).
    if v_r.m_id is not null and v_r.m_statut <> 'afaire' then
      continue;
    end if;

    if v_r.choix = 'rien' then
      if v_r.m_id is not null then
        delete from public.menages where id = v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne;
        v_change := true;
      end if;
      continue;
    end if;

    if v_r.m_id is not null and v_r.m_type::text = v_r.choix::text and v_r.m_personne = v_r.personne_id then
      continue;
    end if;

    if v_r.personne_id is null then
      raise exception 'La chambre % n’a personne : choisissez qui la fait.', v_r.numero using errcode = 'P0001';
    end if;
    if not coalesce(v_r.p_active, false) or v_r.p_role <> 'employe' then
      raise exception 'La personne prévue pour la chambre % n’est plus active.', v_r.numero using errcode = 'P0001';
    end if;

    v_change := true;
    if v_r.m_id is null then
      insert into public.menages (jour, chambre_id, type, personne_id)
      values (p_jour, v_r.chambre_id, v_r.choix::text::public.type_menage, v_r.personne_id)
      returning id into v_id;
      v_ordre := v_ordre || v_id;
      v_touchees := v_touchees || v_r.personne_id;
    else
      if v_r.m_personne <> v_r.personne_id then
        update public.menages set personne_id = v_r.personne_id where id = v_r.m_id;
        v_ordre := v_ordre || v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne || v_r.personne_id;
      end if;
      if v_r.m_type::text <> v_r.choix::text then
        update public.menages set type = v_r.choix::text::public.type_menage where id = v_r.m_id;
        v_touchees := v_touchees || v_r.personne_id;
      end if;
    end if;
  end loop;

  -- Rien n'a changé sur un jour déjà envoyé : les attentes restantes sont sans effet (lignes déjà
  -- faites entre-temps) ; on les efface et on n'écrit rien d'autre.
  if not v_premier and not v_change then
    delete from public.preparation where jour = p_jour;
    return 0;
  end if;

  -- Priorités des lignes placées : après les autres lignes de la personne, départs d'abord,
  -- puis ordre des chambres.
  update public.menages m
  set priorite = o.base + o.rn
  from (
    select n.id,
           row_number() over (
             partition by n.personne_id
             order by (n.type = 'recouche'), array_position(v_ordre, n.id)
           ) as rn,
           coalesce((
             select max(x.priorite) from public.menages x
             where x.jour = p_jour and x.personne_id = n.personne_id and x.id <> all (v_ordre)
           ), 0) as base
    from public.menages n
    where n.id = any (v_ordre)
  ) o
  where m.id = o.id;

  delete from public.preparation where jour = p_jour;
  insert into public.journees (jour, envoyee_a) values (p_jour, now())
  on conflict (jour) do update set envoyee_a = excluded.envoyee_a;

  if p_jour = v_aujourdhui then
    v_debut_jour := p_jour::timestamp at time zone coalesce(
      (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
    for v_personne in
      select distinct t.id from unnest(v_touchees) t(id)
      join public.personnes p on p.id = t.id and p.active
      order by t.id
    loop
      select count(*) into v_n from public.menages
      where jour = p_jour and personne_id = v_personne and statut = 'afaire';
      -- Une seule notification de liste par personne et par jour : la précédente est remplacée.
      delete from public.notifications
      where pour_personne = v_personne
        and cree_a >= v_debut_jour
        and (texte like 'Votre liste du jour est prête%'
             or texte like 'La direction a mis votre liste à jour%'
             or texte = 'Vous n’avez plus de chambre à faire aujourd’hui');
      insert into public.notifications (texte, pour_personne)
      values (
        case
          when v_n = 0 then 'Vous n’avez plus de chambre à faire aujourd’hui'
          else case when v_premier then 'Votre liste du jour est prête : '
                    else 'La direction a mis votre liste à jour : ' end
               || v_n || case when v_n = 1 then ' chambre à faire' else ' chambres à faire' end
        end,
        v_personne);
      v_prevenues := v_prevenues + 1;
    end loop;
    perform prive.journal('La direction a envoyé la liste du jour');
  else
    perform prive.journal('La direction a préparé la liste du ' || to_char(p_jour, 'DD/MM'));
  end if;

  return v_prevenues;
end;
$$;

-- retirer_chambre (remplace 0007) ----------------------------------------------------
-- Passe la chambre à active = false (jamais effacée). Refusé si elle est terminée ou contrôlée
-- aujourd'hui. Ses ménages « à faire » d'aujourd'hui ET des jours suivants (jours déjà envoyés à
-- l'avance) et ses préparations en attente (aujourd'hui et après) sont effacés. Retirer deux fois
-- ne change rien.
create or replace function public.retirer_chambre(p_chambre uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_c public.chambres;
  v_jour date := public.aujourd_hui();
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  -- « for no key update » : compatible avec le « key share » des notifications portant chambre_id
  -- (voir en-tête), mais pas avec le « for share » d'un envoi ou d'une préparation en cours.
  select * into v_c from public.chambres where id = p_chambre for no key update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if not v_c.active then
    return;
  end if;
  -- Verrouille les ménages de la chambre (aujourd'hui et après) : un « terminer » simultané attend,
  -- puis est vu ici.
  perform 1 from public.menages where chambre_id = p_chambre and jour >= v_jour order by id for update;
  if exists (
    select 1 from public.menages
    where chambre_id = p_chambre and jour = v_jour and statut in ('termine', 'controle')
  ) then
    raise exception 'Cette chambre a déjà été faite aujourd’hui : retirez-la demain.' using errcode = 'P0001';
  end if;

  delete from public.menages where chambre_id = p_chambre and jour >= v_jour and statut = 'afaire';
  delete from public.preparation where chambre_id = p_chambre and jour >= v_jour;
  update public.chambres set active = false where id = p_chambre;
end;
$$;

-- Droits (create or replace les garde ; reposés par sûreté) ---------------------------
revoke all on function public.preparation_du_jour(date) from public, anon;
revoke all on function public.preparer(date, uuid, public.choix_menage, uuid) from public, anon;
revoke all on function public.annuler_preparation(date) from public, anon;
revoke all on function public.envoyer_preparation(date) from public, anon;
revoke all on function public.retirer_chambre(uuid) from public, anon;
grant execute on function public.preparation_du_jour(date) to authenticated;
grant execute on function public.preparer(date, uuid, public.choix_menage, uuid) to authenticated;
grant execute on function public.annuler_preparation(date) to authenticated;
grant execute on function public.envoyer_preparation(date) to authenticated;
grant execute on function public.retirer_chambre(uuid) to authenticated;

-- ================================================================================================
-- Partie 11 · supabase/migrations/0011_notifications.sql
-- ================================================================================================

-- RoomSignal · 0011 · Notifications de la cloche : mes_notifications() et marquer_lues().
-- Fichier rejouable. Les règles de lecture des tables (0002) ne changent pas : la direction lit
-- toujours toute la table notifications. La CLOCHE, elle, ne montre que ce qui est adressé à la
-- personne connectée : un seul prédicat, prive.notification_pour_moi, utilisé par les deux fonctions.

-- Prédicat « adressé à moi » -------------------------------------------------------------
--   employé     : pour_personne = moi ;
--   contrôleuse : pour_role = 'controleuse', ou pour_personne = moi ;
--   direction   : pour_role = 'direction', pour_personne = moi, ou aucun destinataire.
-- La direction ne reçoit pas les lignes du rôle contrôleuse : chaque événement de l'encadrement
-- crée déjà une ligne par rôle (prive.notifier_encadrement), rien n'est donc perdu ni doublé.
create or replace function prive.notification_pour_moi(n public.notifications, p_moi public.personnes)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_moi.id is not null and (
    n.pour_personne = p_moi.id
    or (p_moi.role = 'controleuse' and n.pour_role = 'controleuse')
    or (p_moi.role = 'direction' and (
          n.pour_role = 'direction'
          or (n.pour_role is null and n.pour_personne is null)))
  )
$$;
revoke all on function prive.notification_pour_moi(public.notifications, public.personnes) from public, anon, authenticated;

-- Début de la fenêtre de la cloche : hier à 0 h, heure de l'hôtel (2 jours : hier et aujourd'hui).
create or replace function prive.debut_cloche()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select (public.aujourd_hui() - 1)::timestamp at time zone coalesce(
    (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich')
$$;
revoke all on function prive.debut_cloche() from public, anon, authenticated;

-- mes_notifications ------------------------------------------------------------------------
-- Les notifications adressées à soi, d'hier et d'aujourd'hui, de la plus récente à la plus ancienne
-- (p_limite entre 1 et 100, 30 par défaut). lue = une marque existe pour soi dans notifications_lues.
create or replace function public.mes_notifications(p_limite int default 30)
returns table (id uuid, cree_a timestamptz, texte text, chambre_id uuid, lue boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;

  return query
    select n.id, n.cree_a, n.texte, n.chambre_id,
           exists (
             select 1 from public.notifications_lues l
             where l.notification_id = n.id and l.personne_id = v_moi.id
           )
    from public.notifications n
    where prive.notification_pour_moi(n, v_moi)
      and n.cree_a >= prive.debut_cloche()
    order by n.cree_a desc, n.id
    limit least(greatest(coalesce(p_limite, 30), 1), 100);
end;
$$;

-- marquer_lues -----------------------------------------------------------------------------
-- Marque lues, pour soi, toutes les notifications de la cloche (même prédicat, même fenêtre).
-- Renvoie le nombre de marques ajoutées ; un second appel renvoie 0.
create or replace function public.marquer_lues()
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_n int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;

  insert into public.notifications_lues (notification_id, personne_id)
  select n.id, v_moi.id
  from public.notifications n
  where prive.notification_pour_moi(n, v_moi)
    and n.cree_a >= prive.debut_cloche()
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Droits -------------------------------------------------------------------------------------
revoke all on function public.mes_notifications(int) from public, anon;
revoke all on function public.marquer_lues() from public, anon;
grant execute on function public.mes_notifications(int) to authenticated;
grant execute on function public.marquer_lues() to authenticated;

-- ================================================================================================
-- Partie 12 · supabase/migrations/0012_notifications_lues.sql
-- ================================================================================================

-- RoomSignal · 0012 · marquer_lues(p_jusqu_a) : ne marquer que ce que la personne a vu.
-- Fichier rejouable. Remplace marquer_lues() de 0011 (la liste des arguments change : l'ancienne est supprimée).
--
-- Pourquoi : la cloche appelle marquer_lues 1,5 s après l'ouverture du panneau. Une notification arrivée entre
-- l'affichage et l'appel aurait été marquée lue sans avoir été vue. La cloche passe donc l'heure (cree_a) de la
-- plus récente notification qu'elle affiche : seules celles d'avant ou de cette heure-là sont marquées.
-- p_jusqu_a null : tout ce qui est dans la fenêtre (comportement de 0011).

drop function if exists public.marquer_lues();

create or replace function public.marquer_lues(p_jusqu_a timestamptz default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_n int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;

  -- Même prédicat et même fenêtre que mes_notifications (0011).
  insert into public.notifications_lues (notification_id, personne_id)
  select n.id, v_moi.id
  from public.notifications n
  where prive.notification_pour_moi(n, v_moi)
    and n.cree_a >= prive.debut_cloche()
    and (p_jusqu_a is null or n.cree_a <= p_jusqu_a)
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.marquer_lues(timestamptz) from public, anon;
grant execute on function public.marquer_lues(timestamptz) to authenticated;

-- ================================================================================================
-- Partie 13 · supabase/migrations/0013_stockage.sql
-- ================================================================================================

-- RoomSignal · 0013 · Photos des signalements (stockage)
-- Un seau PRIVÉ « signalements » : JPEG seulement, 2 Mo au plus.
-- Nom d'un objet = exactement ce que signaler() accepte : AAAA-MM-JJ/<chambre uuid>/<uuid>.jpg.
-- Règles (rôle authenticated, ce seau seulement) :
--   déposer : un employé actif, sous le jour de l'hôtel et une chambre qu'il a aujourd'hui ;
--   lire    : contrôleuse et direction, tout ; un employé, les photos qu'il a déposées ;
--   remplacer, supprimer : aucune règle, donc personne depuis le navigateur. anon : rien.
-- Fichier rejouable.

-- Seau -----------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signalements', 'signalements', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Dépôt permis ? ---------------------------------------------------------------------------
-- Vrai seulement si :
--   • la personne connectée est un employé actif (prive.moi() ne renvoie que les personnes actives) ;
--   • le nom vaut exactement <jour de l'hôtel>/<uuid de chambre en minuscules>/<uuid>.jpg
--     (une seule expression ancrée : ni dossier en trop, ni « .. », ni autre extension) ;
--   • cette chambre a un ménage aujourd'hui à son nom.
-- L'expression est vérifiée AVANT la conversion en uuid : un nom mal formé donne faux, jamais une erreur.
create or replace function prive.photo_deposable(p_nom text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jour date := public.aujourd_hui();
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'employe' then
    return false;
  end if;
  if p_nom is null or p_nom !~ (
    '^' || to_char(v_jour, 'YYYY-MM-DD')
    || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.jpg$'
  ) then
    return false;
  end if;
  return exists (
    select 1 from public.menages
    where chambre_id = split_part(p_nom, '/', 2)::uuid
      and jour = v_jour
      and personne_id = v_moi.id
  );
end;
$$;

-- Appelée DANS les règles du stockage, qui s'exécutent avec le rôle de la requête : comme prive.moi() (0002).
revoke all on function prive.photo_deposable(text) from public, anon, authenticated;
grant execute on function prive.photo_deposable(text) to authenticated;

-- Règles sur storage.objects -----------------------------------------------------------------
drop policy if exists signalements_depot on storage.objects;
create policy signalements_depot on storage.objects for insert to authenticated
  with check (
    bucket_id = 'signalements'
    and prive.photo_deposable(name)
  );

-- owner_id : id du compte (texte) qui a déposé l'objet, posé par le service de stockage.
drop policy if exists signalements_lecture on storage.objects;
create policy signalements_lecture on storage.objects for select to authenticated
  using (
    bucket_id = 'signalements'
    and (
      (select (prive.moi()).role) in ('controleuse', 'direction')
      or (
        (select (prive.moi()).role) = 'employe'
        and owner_id = (select auth.uid())::text
      )
    )
  );

-- Pas de règle update ni delete : personne ne remplace ni ne supprime une photo depuis le navigateur.
drop policy if exists signalements_maj on storage.objects;
drop policy if exists signalements_suppression on storage.objects;

-- ================================================================================================
-- Partie 14 · supabase/migrations/0014_historique.sql
-- ================================================================================================

-- RoomSignal · 0014 · Historique des jours passés (direction seulement).
-- Fichier rejouable (create or replace ; droits reposés à la fin).
--
-- historique(p_jours) renvoie un tableau JSON, un objet par jour, du plus récent au plus ancien :
--   • seulement les jours STRICTEMENT avant aujourd'hui (fuseau de l'hôtel) ayant au moins une ligne `menages` ;
--   • les p_jours plus récents de ces jours (p_jours ramené entre 1 et 90 ; null → 30) ;
--   • aucun jour → [].
-- Un jour :
--   { jour 'AAAA-MM-JJ', departs, recouches, total, faites (termine ou controle), controlees,
--     non_faites (restées « à faire » : la journée est figée à minuit), fin (dernier termine_a, horodatage ISO, ou null),
--     note_moyenne (moyenne des notes, 1 décimale, ou null), reprises (lignes avec reprise_a : une chambre renvoyée
--     puis refaite garde reprise_a, elle compte donc comme reprise),
--     personnes: [{ prenom, chambres, faites, fin, note_moyenne }] triées par prénom,
--     signalements: [{ numero, motifs, detail, photo_chemin, prenom, cree_a }] du plus ancien au plus récent }
-- Une personne désactivée depuis, ou une chambre retirée depuis, apparaît quand même (prénom, numéro) :
-- les lignes passées ne sont jamais effacées, seules `active` change.

create or replace function public.historique(p_jours int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jours int := least(greatest(coalesce(p_jours, 30), 1), 90);
  v_resultat jsonb;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;

  with jours as (
    select m.jour
    from public.menages m
    where m.jour < public.aujourd_hui()
    group by m.jour
    order by m.jour desc
    limit v_jours
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'jour', to_char(j.jour, 'YYYY-MM-DD'),
        'departs', t.departs,
        'recouches', t.recouches,
        'total', t.total,
        'faites', t.faites,
        'controlees', t.controlees,
        'non_faites', t.non_faites,
        'fin', t.fin,
        'note_moyenne', t.note_moyenne,
        'reprises', t.reprises,
        'personnes', coalesce(p.liste, '[]'::jsonb),
        'signalements', coalesce(s.liste, '[]'::jsonb)
      )
      order by j.jour desc
    ),
    '[]'::jsonb
  )
  into v_resultat
  from jours j
  -- Totaux du jour.
  cross join lateral (
    select
      count(*) filter (where m.type = 'depart') as departs,
      count(*) filter (where m.type = 'recouche') as recouches,
      count(*) as total,
      count(*) filter (where m.statut in ('termine', 'controle')) as faites,
      count(*) filter (where m.statut = 'controle') as controlees,
      count(*) filter (where m.statut = 'afaire') as non_faites,
      max(m.termine_a) as fin,
      round(avg(m.note), 1) as note_moyenne,
      count(*) filter (where m.reprise_a is not null) as reprises
    from public.menages m
    where m.jour = j.jour
  ) t
  -- Par personne (même désactivée depuis).
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'prenom', x.prenom,
        'chambres', x.chambres,
        'faites', x.faites,
        'fin', x.fin,
        'note_moyenne', x.note_moyenne
      )
      order by x.prenom, x.id
    ) as liste
    from (
      select
        pe.id,
        pe.prenom,
        count(*) as chambres,
        count(*) filter (where m.statut in ('termine', 'controle')) as faites,
        max(m.termine_a) as fin,
        round(avg(m.note), 1) as note_moyenne
      from public.menages m
      join public.personnes pe on pe.id = m.personne_id
      where m.jour = j.jour
      group by pe.id, pe.prenom
    ) x
  ) p
  -- Signalements du jour (chambre retirée depuis : son numéro reste).
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'numero', c.numero,
        'motifs', sg.motifs,
        'detail', sg.detail,
        'photo_chemin', sg.photo_chemin,
        'prenom', pe.prenom,
        'cree_a', sg.cree_a
      )
      order by sg.cree_a, sg.id
    ) as liste
    from public.signalements sg
    join public.chambres c on c.id = sg.chambre_id
    left join public.personnes pe on pe.id = sg.personne_id
    where sg.jour = j.jour
  ) s;

  return v_resultat;
end;
$$;

revoke all on function public.historique(int) from public, anon;
grant execute on function public.historique(int) to authenticated;

-- ================================================================================================
-- Partie 15 · supabase/migrations/0015_chambre_donnee_ailleurs.sql
-- ================================================================================================

-- RoomSignal · 0015 · Chambre donnée à une autre personne ; étage gardé à la réactivation.
-- Remplace (create or replace) terminer et annuler_terminer de 0008, client_present de 0005,
-- creer_chambres de 0007. Fichier rejouable (droits reposés à la fin). Aucun objet nouveau.
--
--  1. terminer, annuler_terminer, client_present : quand la ligne est du jour mais appartient à une
--     autre personne (la direction vient de la réattribuer dans « Préparer la journée »), refus métier
--     P0001 « Cette chambre a été donnée à une autre personne. », que le site affiche tel quel avant
--     de relire la liste. Restent en 42501 (« pas le droit », vérifié par le site) : pas de session,
--     appelant qui n'est pas employé, ligne inconnue, ligne d'un autre jour d'une autre personne.
--     Le reste (verrous, gardes du jour et de l'état, écritures) est repris de 0008 / 0005 sans changement.
--  2. creer_chambres : une chambre retirée réactivée sans étage donné (p_etage null) garde son étage
--     (coalesce) ; une chambre neuve sans étage reste sans étage.
--
-- Messages des refus de ces trois fonctions (affichés tels quels par le site pour un P0001) :
--   42501 Session inconnue.                                  → le site vérifie la session (refusOuSession)
--   42501 Cette chambre ne vous est pas attribuée.           → « Vous n’avez pas le droit de faire cette action. »
--   P0001 Cette chambre a été donnée à une autre personne.
--   P0001 Cette chambre n’est pas du jour.
--   P0001 Cette chambre n’est pas terminée. / Trop tard pour annuler. (annuler_terminer)
--   P0001 Cette chambre n’est plus à faire. (client_present)

-- terminer ---------------------------------------------------------------------------
create or replace function public.terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  -- Verrou de la personne d'abord : deux « terminer » simultanés sur ses deux dernières chambres
  -- ne peuvent pas tous deux manquer la notification « toutes ses chambres ».
  perform 1 from public.personnes where id = v_moi.id for no key update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    return;
  end if;

  update public.menages set statut = 'termine', termine_a = now() where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(v_moi.prenom || ' a terminé la chambre ' || v_numero);

  if not exists (
    select 1 from public.menages
    where personne_id = v_moi.id and jour = v_m.jour and statut = 'afaire'
  ) then
    perform prive.notifier_encadrement(prive.texte_tout_termine(v_moi.prenom), null);
  end if;
end;
$$;

-- annuler_terminer -------------------------------------------------------------------
create or replace function public.annuler_terminer(p_menage uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  perform 1 from public.personnes where id = v_moi.id for no key update;

  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'termine' then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if v_m.termine_a < now() - interval '60 seconds' then
    raise exception 'Trop tard pour annuler.' using errcode = 'P0001';
  end if;

  -- Reprise, client présent et priorité n'ont pas été touchés par terminer : l'état d'avant revient.
  update public.menages set statut = 'afaire', termine_a = null where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  delete from public.activite
  where jour = v_m.jour and cree_a = v_m.termine_a
    and texte = v_moi.prenom || ' a terminé la chambre ' || v_numero;
  delete from public.notifications
  where cree_a = v_m.termine_a and pour_personne is null
    and texte = prive.texte_tout_termine(v_moi.prenom);
end;
$$;

-- client_present ---------------------------------------------------------------------
-- L'employé de la ligne, chambre à faire. Poser deux fois ne crée pas de seconde notification.
create or replace function public.client_present(p_menage uuid, p_present boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_numero text;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Cette chambre n’est plus à faire.' using errcode = 'P0001';
  end if;

  if coalesce(p_present, false) then
    if v_m.client_present_a is not null then
      return;
    end if;
    update public.menages set client_present_a = now() where id = p_menage;
    select numero into v_numero from public.chambres where id = v_m.chambre_id;
    perform prive.notifier_encadrement(
      'Client présent, chambre ' || v_numero || ' (' || v_moi.prenom || ')', v_m.chambre_id);
  else
    update public.menages set client_present_a = null where id = p_menage;
  end if;
end;
$$;

-- creer_chambres ---------------------------------------------------------------------
-- Crée les chambres p_premier .. p_premier + p_nombre - 1 (numéro en texte).
-- Un numéro déjà actif est sauté ; une chambre retirée du même numéro est réactivée avec le type
-- donné, et l'étage donné s'il y en a un (sinon elle garde le sien) ; elle compte comme créée.
-- Renvoie le nombre de chambres créées ou réactivées.
create or replace function public.creer_chambres(p_nombre int, p_premier int, p_etage int, p_type uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_dernier bigint;
  v_n int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_nombre is null or p_nombre not between 1 and 200 then
    raise exception 'Entre 1 et 200 chambres à la fois.' using errcode = 'P0001';
  end if;
  if p_premier is null or p_premier < 1 then
    raise exception 'Le premier numéro doit être au moins 1.' using errcode = 'P0001';
  end if;
  v_dernier := p_premier::bigint + p_nombre - 1;
  if v_dernier > 9999 then
    raise exception 'Le dernier numéro ne peut pas dépasser 9999.' using errcode = 'P0001';
  end if;
  if p_etage is not null and p_etage not between -5 and 200 then
    raise exception 'L’étage va de -5 à 200.' using errcode = 'P0001';
  end if;
  -- Verrou partagé sur le type : une suppression simultanée attend la fin de l'appel.
  perform 1 from public.types_chambre where id = p_type for key share;
  if not found then
    raise exception 'Type de chambre inconnu.' using errcode = 'P0001';
  end if;

  begin
    with numeros as (
      select g::text as numero from generate_series(p_premier, v_dernier::int) g
    ),
    reactivees as (
      update public.chambres c
      set active = true, type_id = p_type, etage = coalesce(p_etage, c.etage)
      from numeros n
      where c.numero = n.numero and not c.active
      returning 1
    ),
    creees as (
      insert into public.chambres (numero, etage, type_id)
      select n.numero, p_etage, p_type
      from numeros n
      where not exists (select 1 from public.chambres c where c.numero = n.numero)
      returning 1
    )
    select (select count(*) from reactivees) + (select count(*) from creees) into v_n;
  exception when unique_violation then
    -- Un autre appel a créé l'un de ces numéros au même instant : rien n'est gardé.
    raise exception 'Un de ces numéros vient d’être créé ailleurs : réessayez.' using errcode = 'P0001';
  end;
  return v_n;
end;
$$;

-- Droits (create or replace les garde ; reposés par sûreté) ---------------------------
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.client_present(uuid, boolean) from public, anon;
revoke all on function public.creer_chambres(int, int, int, uuid) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.client_present(uuid, boolean) to authenticated;
grant execute on function public.creer_chambres(int, int, int, uuid) to authenticated;

-- ================================================================================================
-- Partie 16 · supabase/migrations/0016_push_et_demain.sql
-- ================================================================================================

-- RoomSignal · 0016 · Alertes sur le téléphone verrouillé (Web Push) et liste de demain.
-- Fichier rejouable.
--
-- 1. abonnements_push : les téléphones qui ont accepté les alertes, un par ligne.
-- 2. Chaque notification créée part vers la fonction Edge `pousser`, qui l'envoie aux téléphones
--    de son destinataire. Sans adresse réglée (prive.push_config.url), rien ne part : l'application
--    marche comme avant.
-- 3. Un employé lit aussi ses ménages de DEMAIN (lecture seule : toutes les fonctions d'écriture
--    refusent déjà un jour qui n'est pas aujourd'hui).
-- 4. envoyer_preparation prévient aussi quand le jour envoyé est demain.

create extension if not exists pg_net with schema extensions;

-- 1. Abonnements -----------------------------------------------------------------------------
-- endpoint : adresse donnée par le service de notifications du téléphone (Apple, Google, Mozilla,
-- Microsoft). p256dh et auth : clés du téléphone, qui servent à chiffrer le message pour lui seul.
create table if not exists public.abonnements_push (
  id          uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  cree_a      timestamptz not null default now()
);
create index if not exists abonnements_push_personne_idx on public.abonnements_push (personne_id);

-- Fermée au navigateur : RLS sans aucune règle, aucun droit. Seules les fonctions ci-dessous
-- (et la clé de service, pour retirer un téléphone qui ne répond plus) y touchent.
alter table public.abonnements_push enable row level security;
revoke all on table public.abonnements_push from public, anon, authenticated;
grant select, delete on table public.abonnements_push to service_role;

-- Réglage de l'envoi : l'adresse de la fonction `pousser` de CE projet et un jeton tiré au hasard,
-- que la base joint à chaque appel et que la fonction lui représente (push_a_envoyer) : personne
-- d'autre que la base ne peut donc déclencher un envoi. Une seule ligne.
create table if not exists prive.push_config (
  id    boolean primary key default true check (id),
  url   text,
  jeton text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into prive.push_config (id) values (true) on conflict (id) do nothing;
alter table prive.push_config enable row level security;
revoke all on table prive.push_config from public, anon, authenticated;

-- À lancer une fois à l'installation, dans l'éditeur SQL :
--   select prive.regler_push('https://<référence du projet>.supabase.co/functions/v1/pousser');
-- null coupe l'envoi.
create or replace function prive.regler_push(p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_url is not null and p_url !~ '^https://[a-z0-9.-]+/functions/v1/pousser$' then
    raise exception 'Adresse attendue : https://<projet>.supabase.co/functions/v1/pousser' using errcode = 'P0001';
  end if;
  update prive.push_config set url = p_url where id;
end;
$$;
revoke all on function prive.regler_push(text) from public, anon, authenticated;

-- Services de notifications acceptés. Le serveur n'écrira jamais vers une autre adresse :
-- une personne connectée ne peut donc pas lui faire appeler un site de son choix.
create or replace function prive.endpoint_push_valide(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_endpoint is not null
     and length(p_endpoint) <= 1000
     and p_endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[A-Za-z0-9_.~:/?=&%+-]+$'
$$;
revoke all on function prive.endpoint_push_valide(text) from public, anon, authenticated;

-- abonner_push ---------------------------------------------------------------------------------
-- Enregistre CE téléphone pour la personne connectée. Le même téléphone repris par une autre
-- personne change de propriétaire (un téléphone = une personne). 5 téléphones au plus par
-- personne : le plus ancien cède sa place.
create or replace function public.abonner_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  if not prive.endpoint_push_valide(p_endpoint)
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{40,200}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{10,100}$' then
    raise exception 'Ce téléphone ne peut pas recevoir les alertes.' using errcode = 'P0001';
  end if;

  -- Verrou sur sa propre ligne : deux enregistrements simultanés de la même personne se suivent.
  perform 1 from public.personnes where id = v_moi.id for no key update;

  insert into public.abonnements_push (personne_id, endpoint, p256dh, auth)
  values (v_moi.id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set personne_id = excluded.personne_id, p256dh = excluded.p256dh, auth = excluded.auth, cree_a = now();

  delete from public.abonnements_push
  where id in (
    select a.id from public.abonnements_push a
    where a.personne_id = v_moi.id
    order by a.cree_a desc, a.id
    offset 5
  );
end;
$$;

-- desabonner_push ------------------------------------------------------------------------------
-- Retire CE téléphone (déconnexion, ou alertes coupées). Seulement s'il est à la personne connectée.
create or replace function public.desabonner_push(p_endpoint text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  delete from public.abonnements_push where endpoint = p_endpoint and personne_id = v_moi.id;
end;
$$;

revoke all on function public.abonner_push(text, text, text) from public, anon;
revoke all on function public.desabonner_push(text) from public, anon;
grant execute on function public.abonner_push(text, text, text) to authenticated;
grant execute on function public.desabonner_push(text) to authenticated;

-- Code changé (le compte de la personne est détaché) ou personne désactivée : ses téléphones sont
-- retirés tout de suite. Un téléphone perdu ne reçoit donc plus rien dès que la direction change le code.
create or replace function prive.oublier_telephones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.abonnements_push where personne_id = new.id;
  return new;
end;
$$;
revoke all on function prive.oublier_telephones() from public, anon, authenticated;

drop trigger if exists oublier_telephones on public.personnes;
create trigger oublier_telephones after update of compte_id, active on public.personnes
  for each row
  when ((old.compte_id is not null and new.compte_id is distinct from old.compte_id) or (old.active and not new.active))
  execute function prive.oublier_telephones();

-- 2. Départ vers la fonction `pousser` ---------------------------------------------------------
-- push_a_envoyer : appelée par la fonction Edge seulement (clé de service), avec le jeton reçu de
-- la base. Rend le texte et les téléphones des destinataires, selon le MÊME prédicat que la cloche
-- (prive.notification_pour_moi), personnes actives seulement. Jeton faux : aucune ligne.
create or replace function public.push_a_envoyer(p_notification uuid, p_jeton text)
returns table (texte text, endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = ''
as $$
  select n.texte, a.endpoint, a.p256dh, a.auth
  from public.notifications n
  join public.personnes p on p.active and prive.notification_pour_moi(n, p)
  join public.abonnements_push a on a.personne_id = p.id
  where n.id = p_notification
    and p_jeton is not null
    and exists (select 1 from prive.push_config c where c.id and c.jeton = p_jeton)
$$;
revoke all on function public.push_a_envoyer(uuid, text) from public, anon, authenticated;
grant execute on function public.push_a_envoyer(uuid, text) to service_role;

-- Déclencheur : après chaque notification créée, un appel (asynchrone, après la validation de la
-- transaction) à la fonction `pousser`. Une panne d'envoi ne bloque JAMAIS l'action de la personne.
create or replace function prive.pousser()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c prive.push_config;
begin
  select * into v_c from prive.push_config where id;
  if v_c.url is null then
    return new;
  end if;
  begin
    perform net.http_post(
      url := v_c.url,
      body := jsonb_build_object('notification', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-roomsignal-jeton', v_c.jeton),
      timeout_milliseconds := 15000
    );
  exception when others then
    raise warning 'RoomSignal : alerte non envoyée (%).', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function prive.pousser() from public, anon, authenticated;

drop trigger if exists pousser on public.notifications;
create trigger pousser after insert on public.notifications
  for each row execute function prive.pousser();

-- 3. Liste de demain, en lecture --------------------------------------------------------------
-- Ménages : l'employé, les siens d'aujourd'hui ET de demain ; la contrôleuse, tous ceux du jour ;
-- la direction, tout. Les lignes de demain n'existent qu'une fois la journée envoyée.
drop policy if exists lecture on public.menages;
create policy lecture on public.menages for select to authenticated
  using (
    (select (prive.moi()).role) = 'direction'
    or (
      jour = (select public.aujourd_hui())
      and (
        (select (prive.moi()).role) = 'controleuse'
        or personne_id = (select (prive.moi()).id)
      )
    )
    or (
      jour = (select public.aujourd_hui()) + 1
      and personne_id = (select (prive.moi()).id)
    )
  );

-- 4. envoyer_preparation (remplace 0010) ------------------------------------------------------
-- Inchangée, sauf la fin : un envoi pour DEMAIN prévient aussi les personnes dont la liste change
-- (« Votre liste de demain (05/12) est prête : N chambres à faire » : la date reste juste si la
-- notification est relue le lendemain). Plus loin que demain : personne
-- n'est prévenu, comme avant.
create or replace function public.envoyer_preparation(p_jour date)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_aujourdhui date := public.aujourd_hui();
  v_premier boolean;
  v_r record;
  v_ordre uuid[] := '{}';      -- lignes à placer (nouvelles ou réattribuées), dans l'ordre des chambres
  v_touchees uuid[] := '{}';   -- personnes dont la liste change
  v_change boolean := false;   -- au moins une ligne menages écrite ou effacée
  v_id uuid;
  v_n int;
  v_prevenues int := 0;
  v_debut_jour timestamptz;
  v_personne uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;
  if p_jour is null then
    raise exception 'Jour manquant.' using errcode = 'P0001';
  end if;
  if p_jour < v_aujourdhui then
    raise exception 'Ce jour est passé : il ne se prépare plus.' using errcode = 'P0001';
  end if;
  perform prive.verifier_jour(p_jour);

  -- 1. Verrou du jour.
  perform prive.verrou_preparation(p_jour);

  v_premier := not exists (select 1 from public.journees where jour = p_jour and envoyee_a is not null);

  -- 2. Personnes concernées (lignes du jour ∪ proposition), par id croissant.
  perform 1 from public.personnes
  where id in (
    select m.personne_id from public.menages m where m.jour = p_jour
    union
    select pr.personne_id from prive.proposition(p_jour) pr where pr.personne_id is not null
  )
  order by id
  for no key update;

  -- 3. Chambres actives, « for share » : un retrait simultané passe avant ou après, jamais pendant.
  perform 1 from public.chambres where active order by id for share;

  -- 4. Lignes du jour.
  perform 1 from public.menages where jour = p_jour order by id for update;

  -- 5. Lignes « à faire » orphelines (chambre retirée après un envoi) : effacées.
  for v_r in
    delete from public.menages m
    using public.chambres c
    where m.jour = p_jour and m.statut = 'afaire' and c.id = m.chambre_id and not c.active
    returning m.personne_id
  loop
    v_touchees := v_touchees || v_r.personne_id;
    v_change := true;
  end loop;

  for v_r in
    select pr.chambre_id, pr.choix, pr.personne_id, c.numero,
           m.id as m_id, m.type as m_type, m.personne_id as m_personne, m.statut as m_statut,
           p.active as p_active, p.role as p_role
    from prive.proposition(p_jour) pr
    join public.chambres c on c.id = pr.chambre_id
    left join public.menages m on m.jour = p_jour and m.chambre_id = pr.chambre_id
    left join public.personnes p on p.id = pr.personne_id
    order by pr.rang
  loop
    -- Ligne déjà faite : jamais touchée (course avec terminer).
    if v_r.m_id is not null and v_r.m_statut <> 'afaire' then
      continue;
    end if;

    if v_r.choix = 'rien' then
      if v_r.m_id is not null then
        delete from public.menages where id = v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne;
        v_change := true;
      end if;
      continue;
    end if;

    if v_r.m_id is not null and v_r.m_type::text = v_r.choix::text and v_r.m_personne = v_r.personne_id then
      continue;
    end if;

    if v_r.personne_id is null then
      raise exception 'La chambre % n’a personne : choisissez qui la fait.', v_r.numero using errcode = 'P0001';
    end if;
    if not coalesce(v_r.p_active, false) or v_r.p_role <> 'employe' then
      raise exception 'La personne prévue pour la chambre % n’est plus active.', v_r.numero using errcode = 'P0001';
    end if;

    v_change := true;
    if v_r.m_id is null then
      insert into public.menages (jour, chambre_id, type, personne_id)
      values (p_jour, v_r.chambre_id, v_r.choix::text::public.type_menage, v_r.personne_id)
      returning id into v_id;
      v_ordre := v_ordre || v_id;
      v_touchees := v_touchees || v_r.personne_id;
    else
      if v_r.m_personne <> v_r.personne_id then
        update public.menages set personne_id = v_r.personne_id where id = v_r.m_id;
        v_ordre := v_ordre || v_r.m_id;
        v_touchees := v_touchees || v_r.m_personne || v_r.personne_id;
      end if;
      if v_r.m_type::text <> v_r.choix::text then
        update public.menages set type = v_r.choix::text::public.type_menage where id = v_r.m_id;
        v_touchees := v_touchees || v_r.personne_id;
      end if;
    end if;
  end loop;

  -- Rien n'a changé sur un jour déjà envoyé : les attentes restantes sont sans effet (lignes déjà
  -- faites entre-temps) ; on les efface et on n'écrit rien d'autre.
  if not v_premier and not v_change then
    delete from public.preparation where jour = p_jour;
    return 0;
  end if;

  -- Priorités des lignes placées : après les autres lignes de la personne, départs d'abord,
  -- puis ordre des chambres.
  update public.menages m
  set priorite = o.base + o.rn
  from (
    select n.id,
           row_number() over (
             partition by n.personne_id
             order by (n.type = 'recouche'), array_position(v_ordre, n.id)
           ) as rn,
           coalesce((
             select max(x.priorite) from public.menages x
             where x.jour = p_jour and x.personne_id = n.personne_id and x.id <> all (v_ordre)
           ), 0) as base
    from public.menages n
    where n.id = any (v_ordre)
  ) o
  where m.id = o.id;

  delete from public.preparation where jour = p_jour;
  insert into public.journees (jour, envoyee_a) values (p_jour, now())
  on conflict (jour) do update set envoyee_a = excluded.envoyee_a;

  if p_jour = v_aujourdhui then
    v_debut_jour := p_jour::timestamp at time zone coalesce(
      (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
    for v_personne in
      select distinct t.id from unnest(v_touchees) t(id)
      join public.personnes p on p.id = t.id and p.active
      order by t.id
    loop
      select count(*) into v_n from public.menages
      where jour = p_jour and personne_id = v_personne and statut = 'afaire';
      -- Une seule notification de liste par personne et par jour : la précédente est remplacée.
      delete from public.notifications
      where pour_personne = v_personne
        and cree_a >= v_debut_jour
        and (texte like 'Votre liste du jour est prête%'
             or texte like 'La direction a mis votre liste à jour%'
             or texte = 'Vous n’avez plus de chambre à faire aujourd’hui');
      insert into public.notifications (texte, pour_personne)
      values (
        case
          when v_n = 0 then 'Vous n’avez plus de chambre à faire aujourd’hui'
          else case when v_premier then 'Votre liste du jour est prête : '
                    else 'La direction a mis votre liste à jour : ' end
               || v_n || case when v_n = 1 then ' chambre à faire' else ' chambres à faire' end
        end,
        v_personne);
      v_prevenues := v_prevenues + 1;
    end loop;
    perform prive.journal('La direction a envoyé la liste du jour');
  elsif p_jour = v_aujourdhui + 1 then
    -- Envoi la veille : même règle, avec les textes « de demain ». Une seule notification de liste
    -- de demain par personne : celle d'un envoi précédent du même soir est remplacée.
    v_debut_jour := v_aujourdhui::timestamp at time zone coalesce(
      (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
    for v_personne in
      select distinct t.id from unnest(v_touchees) t(id)
      join public.personnes p on p.id = t.id and p.active
      order by t.id
    loop
      select count(*) into v_n from public.menages
      where jour = p_jour and personne_id = v_personne and statut = 'afaire';
      delete from public.notifications
      where pour_personne = v_personne
        and cree_a >= v_debut_jour
        and (texte like 'Votre liste de demain %'
             or texte like 'La direction a mis à jour votre liste de demain %'
             or texte like 'Vous n’avez plus de chambre à faire demain %');
      insert into public.notifications (texte, pour_personne)
      values (
        case
          when v_n = 0 then 'Vous n’avez plus de chambre à faire demain (' || to_char(p_jour, 'DD/MM') || ')'
          else case when v_premier then 'Votre liste de demain (' || to_char(p_jour, 'DD/MM') || ') est prête : '
                    else 'La direction a mis à jour votre liste de demain (' || to_char(p_jour, 'DD/MM') || ') : ' end
               || v_n || case when v_n = 1 then ' chambre à faire' else ' chambres à faire' end
        end,
        v_personne);
      v_prevenues := v_prevenues + 1;
    end loop;
    perform prive.journal('La direction a envoyé la liste de demain (' || to_char(p_jour, 'DD/MM') || ')');
  else
    perform prive.journal('La direction a préparé la liste du ' || to_char(p_jour, 'DD/MM'));
  end if;

  return v_prevenues;
end;
$$;

-- ================================================================================================
-- Partie 17 · Vérification finale
-- ================================================================================================

-- Tout ce dont le site et les fonctions ont besoin doit être là ; sinon, message clair.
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
$$;
