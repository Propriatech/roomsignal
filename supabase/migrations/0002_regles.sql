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
