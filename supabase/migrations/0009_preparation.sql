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
