-- RoomSignal · 0015 · Chambre donnée à une autre personne ; étage gardé à la réactivation.
-- Remplace (create or replace) terminer et annuler_terminer de 0008, client_present de 0005,
-- creer_chambres de 0007. Fichier rejouable (droits reposés à la fin). Aucun objet nouveau.
--
--  1. terminer, annuler_terminer, client_present : quand la ligne est du jour mais appartient à une
--     autre personne (la direction vient de la réattribuer dans « Préparer la journée »), refus métier
--     P0001 « Cette chambre a été donnée à une autre personne. », que le site affiche tel quel avant
--     de relire la liste. Restent en 42501 (« pas le droit », vérifié par le site) : pas de session,
--     appelant qui n'est pas employé, ligne inconnue, ligne d'un autre jour d'une autre personne.
--     Le reste (verrous, gardes du jour et de l'état, écritures) est repris de 0008 / 0005 sans changement.
--  2. creer_chambres : une chambre retirée réactivée sans étage donné (p_etage null) garde son étage
--     (coalesce) ; une chambre neuve sans étage reste sans étage.
--
-- Messages des refus de ces trois fonctions (affichés tels quels par le site pour un P0001) :
--   42501 Session inconnue.                                  → le site vérifie la session (refusOuSession)
--   42501 Cette chambre ne vous est pas attribuée.           → « Vous n’avez pas le droit de faire cette action. »
--   P0001 Cette chambre a été donnée à une autre personne.
--   P0001 Cette chambre n’est pas du jour.
--   P0001 Cette chambre n’est pas terminée. / Trop tard pour annuler. (annuler_terminer)
--   P0001 Cette chambre n’est plus à faire. (client_present)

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
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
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
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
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

-- client_present ---------------------------------------------------------------------
-- L'employé de la ligne, chambre à faire. Poser deux fois ne crée pas de seconde notification.
create or replace function public.client_present(p_menage uuid, p_present boolean)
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
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.personne_id <> v_moi.id then
    if v_moi.role = 'employe' and v_m.jour = public.aujourd_hui() then
      raise exception 'Cette chambre a été donnée à une autre personne.' using errcode = 'P0001';
    end if;
    raise exception 'Cette chambre ne vous est pas attribuée.' using errcode = '42501';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Cette chambre n’est plus à faire.' using errcode = 'P0001';
  end if;

  if coalesce(p_present, false) then
    if v_m.client_present_a is not null then
      return;
    end if;
    update public.menages set client_present_a = now() where id = p_menage;
    select numero into v_numero from public.chambres where id = v_m.chambre_id;
    perform prive.notifier_encadrement(
      'Client présent, chambre ' || v_numero || ' (' || v_moi.prenom || ')', v_m.chambre_id);
  else
    update public.menages set client_present_a = null where id = p_menage;
  end if;
end;
$$;

-- creer_chambres ---------------------------------------------------------------------
-- Crée les chambres p_premier .. p_premier + p_nombre - 1 (numéro en texte).
-- Un numéro déjà actif est sauté ; une chambre retirée du même numéro est réactivée avec le type
-- donné, et l'étage donné s'il y en a un (sinon elle garde le sien) ; elle compte comme créée.
-- Renvoie le nombre de chambres créées ou réactivées.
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
      set active = true, type_id = p_type, etage = coalesce(p_etage, c.etage)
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

-- Droits (create or replace les garde ; reposés par sûreté) ---------------------------
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.client_present(uuid, boolean) from public, anon;
revoke all on function public.creer_chambres(int, int, int, uuid) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.client_present(uuid, boolean) to authenticated;
grant execute on function public.creer_chambres(int, int, int, uuid) to authenticated;
