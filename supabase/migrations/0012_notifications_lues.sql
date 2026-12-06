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
