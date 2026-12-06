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
