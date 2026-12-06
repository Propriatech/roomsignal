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
