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
