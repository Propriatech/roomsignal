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
