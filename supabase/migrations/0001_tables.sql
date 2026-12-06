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

insert into public.types_chambre (nom)
values ('Simple'), ('Double'), ('Famille'), ('Suite'), ('Appartement')
on conflict (nom) do nothing;
