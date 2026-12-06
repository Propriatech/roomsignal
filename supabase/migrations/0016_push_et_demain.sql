-- RoomSignal · 0016 · Alertes sur le téléphone verrouillé (Web Push) et liste de demain.
-- Fichier rejouable.
--
-- 1. abonnements_push : les téléphones qui ont accepté les alertes, un par ligne.
-- 2. Chaque notification créée part vers la fonction Edge `pousser`, qui l'envoie aux téléphones
--    de son destinataire. Sans adresse réglée (prive.push_config.url), rien ne part : l'application
--    marche comme avant.
-- 3. Un employé lit aussi ses ménages de DEMAIN (lecture seule : toutes les fonctions d'écriture
--    refusent déjà un jour qui n'est pas aujourd'hui).
-- 4. envoyer_preparation prévient aussi quand le jour envoyé est demain.

create extension if not exists pg_net with schema extensions;

-- 1. Abonnements -----------------------------------------------------------------------------
-- endpoint : adresse donnée par le service de notifications du téléphone (Apple, Google, Mozilla,
-- Microsoft). p256dh et auth : clés du téléphone, qui servent à chiffrer le message pour lui seul.
create table if not exists public.abonnements_push (
  id          uuid primary key default gen_random_uuid(),
  personne_id uuid not null references public.personnes (id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  cree_a      timestamptz not null default now()
);
create index if not exists abonnements_push_personne_idx on public.abonnements_push (personne_id);

-- Fermée au navigateur : RLS sans aucune règle, aucun droit. Seules les fonctions ci-dessous
-- (et la clé de service, pour retirer un téléphone qui ne répond plus) y touchent.
alter table public.abonnements_push enable row level security;
revoke all on table public.abonnements_push from public, anon, authenticated;
grant select, delete on table public.abonnements_push to service_role;

-- Réglage de l'envoi : l'adresse de la fonction `pousser` de CE projet et un jeton tiré au hasard,
-- que la base joint à chaque appel et que la fonction lui représente (push_a_envoyer) : personne
-- d'autre que la base ne peut donc déclencher un envoi. Une seule ligne.
create table if not exists prive.push_config (
  id    boolean primary key default true check (id),
  url   text,
  jeton text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into prive.push_config (id) values (true) on conflict (id) do nothing;
alter table prive.push_config enable row level security;
revoke all on table prive.push_config from public, anon, authenticated;

-- À lancer une fois à l'installation, dans l'éditeur SQL :
--   select prive.regler_push('https://<référence du projet>.supabase.co/functions/v1/pousser');
-- null coupe l'envoi.
create or replace function prive.regler_push(p_url text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_url is not null and p_url !~ '^https://[a-z0-9.-]+/functions/v1/pousser$' then
    raise exception 'Adresse attendue : https://<projet>.supabase.co/functions/v1/pousser' using errcode = 'P0001';
  end if;
  update prive.push_config set url = p_url where id;
end;
$$;
revoke all on function prive.regler_push(text) from public, anon, authenticated;

-- Services de notifications acceptés. Le serveur n'écrira jamais vers une autre adresse :
-- une personne connectée ne peut donc pas lui faire appeler un site de son choix.
create or replace function prive.endpoint_push_valide(p_endpoint text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_endpoint is not null
     and length(p_endpoint) <= 1000
     and p_endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/[A-Za-z0-9_.~:/?=&%+-]+$'
$$;
revoke all on function prive.endpoint_push_valide(text) from public, anon, authenticated;

-- abonner_push ---------------------------------------------------------------------------------
-- Enregistre CE téléphone pour la personne connectée. Le même téléphone repris par une autre
-- personne change de propriétaire (un téléphone = une personne). 5 téléphones au plus par
-- personne : le plus ancien cède sa place.
create or replace function public.abonner_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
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
  if not prive.endpoint_push_valide(p_endpoint)
     or p_p256dh is null or p_p256dh !~ '^[A-Za-z0-9_-]{40,200}$'
     or p_auth is null or p_auth !~ '^[A-Za-z0-9_-]{10,100}$' then
    raise exception 'Ce téléphone ne peut pas recevoir les alertes.' using errcode = 'P0001';
  end if;

  -- Verrou sur sa propre ligne : deux enregistrements simultanés de la même personne se suivent.
  perform 1 from public.personnes where id = v_moi.id for no key update;

  insert into public.abonnements_push (personne_id, endpoint, p256dh, auth)
  values (v_moi.id, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set personne_id = excluded.personne_id, p256dh = excluded.p256dh, auth = excluded.auth, cree_a = now();

  delete from public.abonnements_push
  where id in (
    select a.id from public.abonnements_push a
    where a.personne_id = v_moi.id
    order by a.cree_a desc, a.id
    offset 5
  );
end;
$$;

-- desabonner_push ------------------------------------------------------------------------------
-- Retire CE téléphone (déconnexion, ou alertes coupées). Seulement s'il est à la personne connectée.
create or replace function public.desabonner_push(p_endpoint text)
returns void
language plpgsql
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
  delete from public.abonnements_push where endpoint = p_endpoint and personne_id = v_moi.id;
end;
$$;

revoke all on function public.abonner_push(text, text, text) from public, anon;
revoke all on function public.desabonner_push(text) from public, anon;
grant execute on function public.abonner_push(text, text, text) to authenticated;
grant execute on function public.desabonner_push(text) to authenticated;

-- Code changé (le compte de la personne est détaché) ou personne désactivée : ses téléphones sont
-- retirés tout de suite. Un téléphone perdu ne reçoit donc plus rien dès que la direction change le code.
create or replace function prive.oublier_telephones()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.abonnements_push where personne_id = new.id;
  return new;
end;
$$;
revoke all on function prive.oublier_telephones() from public, anon, authenticated;

drop trigger if exists oublier_telephones on public.personnes;
create trigger oublier_telephones after update of compte_id, active on public.personnes
  for each row
  when ((old.compte_id is not null and new.compte_id is distinct from old.compte_id) or (old.active and not new.active))
  execute function prive.oublier_telephones();

-- 2. Départ vers la fonction `pousser` ---------------------------------------------------------
-- push_a_envoyer : appelée par la fonction Edge seulement (clé de service), avec le jeton reçu de
-- la base. Rend le texte et les téléphones des destinataires, selon le MÊME prédicat que la cloche
-- (prive.notification_pour_moi), personnes actives seulement. Jeton faux : aucune ligne.
create or replace function public.push_a_envoyer(p_notification uuid, p_jeton text)
returns table (texte text, endpoint text, p256dh text, auth text)
language sql
stable
security definer
set search_path = ''
as $$
  select n.texte, a.endpoint, a.p256dh, a.auth
  from public.notifications n
  join public.personnes p on p.active and prive.notification_pour_moi(n, p)
  join public.abonnements_push a on a.personne_id = p.id
  where n.id = p_notification
    and p_jeton is not null
    and exists (select 1 from prive.push_config c where c.id and c.jeton = p_jeton)
$$;
revoke all on function public.push_a_envoyer(uuid, text) from public, anon, authenticated;
grant execute on function public.push_a_envoyer(uuid, text) to service_role;

-- Déclencheur : après chaque notification créée, un appel (asynchrone, après la validation de la
-- transaction) à la fonction `pousser`. Une panne d'envoi ne bloque JAMAIS l'action de la personne.
create or replace function prive.pousser()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c prive.push_config;
begin
  select * into v_c from prive.push_config where id;
  if v_c.url is null then
    return new;
  end if;
  begin
    perform net.http_post(
      url := v_c.url,
      body := jsonb_build_object('notification', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-roomsignal-jeton', v_c.jeton),
      timeout_milliseconds := 15000
    );
  exception when others then
    raise warning 'RoomSignal : alerte non envoyée (%).', sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function prive.pousser() from public, anon, authenticated;

drop trigger if exists pousser on public.notifications;
create trigger pousser after insert on public.notifications
  for each row execute function prive.pousser();

-- 3. Liste de demain, en lecture --------------------------------------------------------------
-- Ménages : l'employé, les siens d'aujourd'hui ET de demain ; la contrôleuse, tous ceux du jour ;
-- la direction, tout. Les lignes de demain n'existent qu'une fois la journée envoyée.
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
    or (
      jour = (select public.aujourd_hui()) + 1
      and personne_id = (select (prive.moi()).id)
    )
  );

-- 4. envoyer_preparation (remplace 0010) ------------------------------------------------------
-- Inchangée, sauf la fin : un envoi pour DEMAIN prévient aussi les personnes dont la liste change
-- (« Votre liste de demain (05/12) est prête : N chambres à faire » : la date reste juste si la
-- notification est relue le lendemain). Plus loin que demain : personne
-- n'est prévenu, comme avant.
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
  elsif p_jour = v_aujourdhui + 1 then
    -- Envoi la veille : même règle, avec les textes « de demain ». Une seule notification de liste
    -- de demain par personne : celle d'un envoi précédent du même soir est remplacée.
    v_debut_jour := v_aujourdhui::timestamp at time zone coalesce(
      (select r.fuseau from public.reglages r where r.id limit 1), 'Europe/Zurich');
    for v_personne in
      select distinct t.id from unnest(v_touchees) t(id)
      join public.personnes p on p.id = t.id and p.active
      order by t.id
    loop
      select count(*) into v_n from public.menages
      where jour = p_jour and personne_id = v_personne and statut = 'afaire';
      delete from public.notifications
      where pour_personne = v_personne
        and cree_a >= v_debut_jour
        and (texte like 'Votre liste de demain %'
             or texte like 'La direction a mis à jour votre liste de demain %'
             or texte like 'Vous n’avez plus de chambre à faire demain %');
      insert into public.notifications (texte, pour_personne)
      values (
        case
          when v_n = 0 then 'Vous n’avez plus de chambre à faire demain (' || to_char(p_jour, 'DD/MM') || ')'
          else case when v_premier then 'Votre liste de demain (' || to_char(p_jour, 'DD/MM') || ') est prête : '
                    else 'La direction a mis à jour votre liste de demain (' || to_char(p_jour, 'DD/MM') || ') : ' end
               || v_n || case when v_n = 1 then ' chambre à faire' else ' chambres à faire' end
        end,
        v_personne);
      v_prevenues := v_prevenues + 1;
    end loop;
    perform prive.journal('La direction a envoyé la liste de demain (' || to_char(p_jour, 'DD/MM') || ')');
  else
    perform prive.journal('La direction a préparé la liste du ' || to_char(p_jour, 'DD/MM'));
  end if;

  return v_prevenues;
end;
$$;
