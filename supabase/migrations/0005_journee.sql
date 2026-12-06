-- RoomSignal · 0005 · Actions de la journée (employé, contrôle, priorités)
-- Le navigateur n'écrit jamais dans une table : chaque action est une fonction « security definer »
-- qui vérifie elle-même le rôle et la propriété de la ligne. Fichier rejouable.
--
-- Codes d'erreur :
--   42501 : pas le droit (pas de session active, mauvais rôle, ligne d'une autre personne) ;
--   P0001 : refus métier (mauvais état, note hors 1..3, signalement vide…), message court en français.
-- Les actions de l'employé et du contrôle ne portent que sur les lignes du jour (aujourd_hui()).
-- Typographie des textes : apostrophe ’ et guillemets « … » avec espaces insécables.

-- Utilitaires internes (schéma prive, jamais exposé) ---------------------------------

-- Ajoute une ligne au journal d'activité du jour.
create or replace function prive.journal(p_texte text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activite (jour, texte) values (public.aujourd_hui(), p_texte);
$$;

-- Notification pour la direction et la contrôleuse (une ligne par rôle).
create or replace function prive.notifier_encadrement(p_texte text, p_chambre uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (texte, pour_role, chambre_id)
  values (p_texte, 'direction', p_chambre), (p_texte, 'controleuse', p_chambre);
$$;

revoke all on function prive.journal(text) from public, anon, authenticated;
revoke all on function prive.notifier_encadrement(text, uuid) from public, anon, authenticated;

-- Texte de la notification « toutes ses chambres ».
-- (utilisé par terminer et annuler_terminer : un seul endroit pour le texte)
create or replace function prive.texte_tout_termine(p_prenom text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_prenom || ' a terminé toutes ses chambres'
$$;
revoke all on function prive.texte_tout_termine(text) from public, anon, authenticated;

-- terminer ---------------------------------------------------------------------------
-- L'employé de la ligne. Idempotent : une ligne déjà terminée ou contrôlée ne change pas.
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

  update public.menages
  set statut = 'termine', termine_a = now(),
      reprise_motif = null, reprise_a = null, client_present_a = null
  where id = p_menage;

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
-- Le même employé, moins de 60 s après. Retire aussi l'activité et les notifications
-- « toutes ses chambres » créées par ce terminer (même transaction, donc même now()).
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
  if not found or v_m.personne_id <> v_moi.id then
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

-- signaler ---------------------------------------------------------------------------
-- Employé ayant un ménage sur cette chambre aujourd'hui (quel que soit son état).
create or replace function public.signaler(p_chambre uuid, p_motifs text[], p_detail text, p_photo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jour date := public.aujourd_hui();
  v_motifs text[];
  v_photo text := nullif(btrim(p_photo), '');
  v_detail text := nullif(btrim(p_detail), '');
  v_numero text;
  v_texte text;
  v_id uuid;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null then
    raise exception 'Session inconnue.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.menages
    where chambre_id = p_chambre and jour = v_jour and personne_id = v_moi.id
  ) then
    raise exception 'Cette chambre ne vous est pas attribuée aujourd’hui.' using errcode = '42501';
  end if;

  -- Motifs sans doublon, dans l'ordre donné.
  select coalesce(array_agg(m order by premier), '{}') into v_motifs
  from (
    select btrim(x) as m, min(i) as premier
    from unnest(coalesce(p_motifs, '{}')) with ordinality as t(x, i)
    where nullif(btrim(x), '') is not null
    group by btrim(x)
  ) s;

  if cardinality(v_motifs) = 0 and v_photo is null then
    raise exception 'Choisissez un motif ou ajoutez une photo.' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from unnest(v_motifs) m
    where m <> all (coalesce((select r.motifs_signalement from public.reglages r where r.id), '{}'))
  ) then
    raise exception 'Motif inconnu.' using errcode = 'P0001';
  end if;

  insert into public.signalements (jour, chambre_id, personne_id, motifs, detail, photo_chemin)
  values (v_jour, p_chambre, v_moi.id, v_motifs, v_detail, v_photo)
  returning id into v_id;

  select numero into v_numero from public.chambres where id = p_chambre;
  v_texte := v_moi.prenom || ' signale '
    || case when cardinality(v_motifs) > 0
            then '«' || chr(160) || array_to_string(v_motifs, ', ') || chr(160) || '»'
            else 'un problème' end
    || ', chambre ' || v_numero
    || case when v_photo is not null then ' (photo jointe)' else '' end;
  perform prive.notifier_encadrement(v_texte, p_chambre);
  perform prive.journal(v_texte);
  return v_id;
end;
$$;

-- controler --------------------------------------------------------------------------
-- Contrôleuse ou direction. Rappelable pour modifier ; controle_a garde la première validation.
create or replace function public.controler(p_menage uuid, p_note int, p_commentaire text)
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
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut not in ('termine', 'controle') then
    raise exception 'Cette chambre n’est pas terminée.' using errcode = 'P0001';
  end if;
  if p_note is null or p_note not between 1 and 3 then
    raise exception 'La note va de 1 à 3.' using errcode = 'P0001';
  end if;

  update public.menages
  set statut = 'controle', controle_a = coalesce(controle_a, now()),
      note = p_note, commentaire = nullif(btrim(p_commentaire), '')
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  perform prive.journal(
    v_moi.prenom
    || case when v_m.statut = 'controle' then ' a modifié le contrôle de la chambre ' else ' a contrôlé la chambre ' end
    || v_numero || ' : ' || p_note || '/3');
end;
$$;

-- renvoyer ---------------------------------------------------------------------------
-- Contrôleuse ou direction. La chambre repart à faire, en tête de liste, avec son motif.
create or replace function public.renvoyer(p_menage uuid, p_motif text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_m public.menages;
  v_motif text := nullif(btrim(p_motif), '');
  v_numero text;
  v_priorite int;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role not in ('controleuse', 'direction') then
    raise exception 'Réservé à la contrôleuse et à la direction.' using errcode = '42501';
  end if;
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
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

  -- Plus petite priorité de la personne ce jour-là, moins un : la chambre passe en tête.
  select coalesce(min(priorite), 1) - 1 into v_priorite
  from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and id <> p_menage;

  update public.menages
  set statut = 'afaire', reprise_motif = v_motif, reprise_a = now(), priorite = v_priorite,
      termine_a = null, controle_a = null, note = null, commentaire = null
  where id = p_menage;

  select numero into v_numero from public.chambres where id = v_m.chambre_id;
  insert into public.notifications (texte, pour_personne, chambre_id)
  values ('Chambre ' || v_numero || ' à reprendre : ' || v_motif, v_m.personne_id, v_m.chambre_id);
  perform prive.journal(v_moi.prenom || ' a renvoyé la chambre ' || v_numero || ' : ' || v_motif);
end;
$$;

-- deplacer_priorite ------------------------------------------------------------------
-- Direction seulement. Renumérote 1..n les chambres à faire de la personne ce jour-là,
-- la chambre déplacée au rang p_rang (ramené entre 1 et n). L'ordre de départ est celui
-- de la vue menages_ordonnes (ce que voit la direction).
create or replace function public.deplacer_priorite(p_menage uuid, p_rang int)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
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
  select * into v_m from public.menages where id = p_menage for update;
  if not found then
    raise exception 'Chambre introuvable.' using errcode = 'P0001';
  end if;
  if v_m.jour <> public.aujourd_hui() then
    raise exception 'Cette chambre n’est pas du jour.' using errcode = 'P0001';
  end if;
  if v_m.statut <> 'afaire' then
    raise exception 'Seules les chambres à faire se déplacent.' using errcode = 'P0001';
  end if;

  -- Verrouille toutes les chambres à faire de la personne (deux déplacements simultanés s'attendent).
  perform 1 from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire'
  for update;
  select count(*) into v_n from public.menages
  where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire';
  v_rang := greatest(1, least(coalesce(p_rang, 1), v_n));

  update public.menages m
  set priorite = o.nouveau
  from (
    select id,
           case when id = p_menage then v_rang
                when rn >= v_rang then rn + 1
                else rn end as nouveau
    from (
      -- Les autres chambres à faire, numérotées dans l'ordre affiché, puis la chambre déplacée.
      select id,
             row_number() over (
               order by (reprise_a is null), reprise_a desc, (client_present_a is not null), priorite, id
             ) as rn
      from public.menages
      where personne_id = v_m.personne_id and jour = v_m.jour and statut = 'afaire' and id <> p_menage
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

-- Droits des fonctions publiques : authenticated seulement ----------------------------
revoke all on function public.terminer(uuid) from public, anon;
revoke all on function public.annuler_terminer(uuid) from public, anon;
revoke all on function public.client_present(uuid, boolean) from public, anon;
revoke all on function public.signaler(uuid, text[], text, text) from public, anon;
revoke all on function public.controler(uuid, int, text) from public, anon;
revoke all on function public.renvoyer(uuid, text) from public, anon;
revoke all on function public.deplacer_priorite(uuid, int) from public, anon;
grant execute on function public.terminer(uuid) to authenticated;
grant execute on function public.annuler_terminer(uuid) to authenticated;
grant execute on function public.client_present(uuid, boolean) to authenticated;
grant execute on function public.signaler(uuid, text[], text, text) to authenticated;
grant execute on function public.controler(uuid, int, text) to authenticated;
grant execute on function public.renvoyer(uuid, text) to authenticated;
grant execute on function public.deplacer_priorite(uuid, int) to authenticated;

-- Vue menages_ordonnes ---------------------------------------------------------------
-- Les règles de lecture de menages s'appliquent à l'appelant (security_invoker).
-- rang, par personne et par jour : d'abord les chambres à faire — reprises en tête (la plus
-- récente d'abord), puis par priorite, les « client présent » à la fin des chambres à faire —
-- puis les chambres terminées ou contrôlées, la plus récemment terminée d'abord.
create or replace view public.menages_ordonnes
with (security_invoker = true)
as
select m.*,
       row_number() over (
         partition by m.personne_id, m.jour
         order by
           (m.statut <> 'afaire'),
           case when m.statut = 'afaire' then m.reprise_a is null end,
           case when m.statut = 'afaire' then m.reprise_a end desc nulls last,
           case when m.statut = 'afaire' then m.client_present_a is not null end,
           case when m.statut = 'afaire' then m.priorite end,
           m.termine_a desc nulls last,
           m.id
       )::int as rang
from public.menages m;

revoke all on public.menages_ordonnes from public, anon, authenticated;
grant select on public.menages_ordonnes to authenticated;
