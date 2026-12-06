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
