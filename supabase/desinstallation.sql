-- ================================================================================================
-- RoomSignal · desinstallation.sql
--
-- Retire de la base TOUT ce que supabase/installation.sql crée, et rien d'autre : règles et seau
-- « signalements » du stockage, temps réel, vue, fonctions, tables, types, schéma « prive », et les
-- droits par défaut du schéma public que l'installation avait restreints (rendus à ceux de Supabase).
-- Ne touche ni au schéma public lui-même, ni à auth, ni aux tables internes de storage, ni aux extensions.
--
-- EFFACE TOUTES LES DONNÉES DE L'HÔTEL (chambres, personnes, journées, signalements, photos).
-- Sauvegarder avant si besoin. Irréversible.
--
-- Avant de le lancer :
--   1. Supprimer le seau photos : Supabase > Storage > « signalements » > ⋯ > Delete bucket
--      (Supabase interdit de supprimer un seau ou des fichiers par SQL ; ce fichier s'arrête avec
--      un message, sans rien retirer, tant que le seau existe).
-- Après :
--   2. Les comptes de connexion (Authentication > Users, adresses en …@roomsignal.invalid) ne sont pas
--      retirés par ce fichier : les supprimer dans Authentication > Users, ou par l'API admin avec la clé
--      de service (c'est ce que font les essais automatiques).
--
-- Comment le lancer : SQL Editor > New query, coller tout le fichier, Run. Relançable.
-- Tenu à la main : toute nouvelle fonction, table ou type d'une migration doit y être ajouté
-- (npm run installation:assembler vérifie les fonctions).
-- ================================================================================================

-- Seau photos ------------------------------------------------------------------------------------
-- En premier : si le seau existe encore, on s'arrête avant d'avoir rien retiré.
do $$
begin
  if exists (select 1 from storage.buckets where id = 'signalements') then
    raise exception 'RoomSignal : supprimer d''abord le seau photos (Supabase > Storage > signalements > Delete bucket), puis relancer ce fichier. Rien n''a été retiré.';
  end if;
end
$$;

drop policy if exists signalements_depot on storage.objects;
drop policy if exists signalements_lecture on storage.objects;
drop policy if exists signalements_maj on storage.objects;
drop policy if exists signalements_suppression on storage.objects;

-- Temps réel -------------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['menages', 'signalements', 'notifications', 'preparation', 'journees', 'chambres', 'activite']
  loop
    if exists (select 1 from pg_publication_tables
               where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end
$$;

-- Vue --------------------------------------------------------------------------------------------
drop view if exists public.menages_ordonnes;

-- Règles d'accès de nos tables (elles appellent prive.moi(), à retirer avant les fonctions) --------
do $$
declare
  r record;
begin
  for r in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename = any (array['reglages', 'types_chambre', 'chambres', 'personnes',
      'journees', 'menages', 'preparation', 'signalements', 'notifications', 'notifications_lues', 'activite',
      'tentatives_connexion', 'abonnements_push'])
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end
$$;

-- Déclencheur des alertes sur le téléphone (il appelle prive.pousser(), à retirer avant les fonctions) --
do $$
begin
  if to_regclass('public.notifications') is not null then
    drop trigger if exists pousser on public.notifications;
  end if;
  if to_regclass('public.personnes') is not null then
    drop trigger if exists oublier_telephones on public.personnes;
  end if;
end
$$;

-- Fonctions (toutes les versions de chaque nom) ---------------------------------------------------
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname = any (array[
             'abonner_push', 'desabonner_push', 'push_a_envoyer',
             'ajouter_type', 'annuler_preparation', 'annuler_terminer', 'aujourd_hui', 'client_present',
             'controler', 'creer_chambres', 'deplacer_priorite', 'envoyer_preparation', 'historique',
             'marquer_lues', 'mes_notifications', 'modifier_chambre', 'premier_compte', 'preparation_du_jour',
             'preparer', 'renvoyer', 'retirer_chambre', 'signaler', 'supprimer_type', 'terminer']))
       or n.nspname = 'prive'
  loop
    execute format('drop function if exists %s', f);
  end loop;
end
$$;

-- Tables (des plus dépendantes aux moins dépendantes) ---------------------------------------------
drop table if exists public.abonnements_push;
drop table if exists prive.push_config;
drop table if exists public.notifications_lues;
drop table if exists public.notifications;
drop table if exists public.activite;
drop table if exists public.signalements;
drop table if exists public.preparation;
drop table if exists public.menages;
drop table if exists public.journees;
drop table if exists public.personnes;
drop table if exists public.chambres;
drop table if exists public.types_chambre;
drop table if exists public.reglages;
drop table if exists public.tentatives_connexion;
drop table if exists prive.tentatives_connexion;

-- Types ------------------------------------------------------------------------------------------
drop type if exists public.choix_menage;
drop type if exists public.type_menage;
drop type if exists public.statut_menage;
drop type if exists public.role_personne;

-- Schéma privé (refusé s'il contient encore autre chose : rien n'est supprimé en cascade) ----------
drop schema if exists prive;

-- Droits par défaut du schéma public : l'inverse exact de 0002 (valeurs d'origine de Supabase) ----
alter default privileges in schema public grant all on tables to anon;
alter default privileges in schema public grant insert, update, delete, truncate, references, trigger on tables to authenticated;
alter default privileges in schema public grant execute on functions to anon;

-- Vérification -----------------------------------------------------------------------------------
do $$
declare
  reste text[];
begin
  select array_agg(x) into reste from (
    select 'table ' || c.relname as x from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = any (array['reglages', 'types_chambre', 'chambres', 'personnes',
        'journees', 'menages', 'preparation', 'signalements', 'notifications', 'notifications_lues', 'activite',
        'tentatives_connexion', 'menages_ordonnes'])
    union all
    select 'type ' || t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
      where n.nspname = 'public' and t.typname = any (array['choix_menage', 'type_menage', 'statut_menage', 'role_personne'])
    union all
    select 'fonction ' || p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = any (array['ajouter_type', 'annuler_preparation', 'annuler_terminer',
        'aujourd_hui', 'client_present', 'controler', 'creer_chambres', 'deplacer_priorite', 'envoyer_preparation',
        'historique', 'marquer_lues', 'mes_notifications', 'modifier_chambre', 'premier_compte', 'preparation_du_jour',
        'preparer', 'renvoyer', 'retirer_chambre', 'signaler', 'supprimer_type', 'terminer'])
    union all
    select 'schéma prive' from pg_namespace where nspname = 'prive'
    union all
    select 'règle storage ' || policyname from pg_policies
      where schemaname = 'storage' and tablename = 'objects' and policyname like 'signalements%'
    union all
    select 'seau signalements' from storage.buckets where id = 'signalements'
  ) r;
  if reste is not null then
    raise exception 'RoomSignal : désinstallation incomplète, il reste : %', array_to_string(reste, ', ');
  end if;
  raise notice 'RoomSignal : tout est retiré. Reste à supprimer les comptes …@roomsignal.invalid (Authentication > Users).';
end
$$;
