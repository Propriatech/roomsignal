-- RoomSignal · 0013 · Photos des signalements (stockage)
-- Un seau PRIVÉ « signalements » : JPEG seulement, 2 Mo au plus.
-- Nom d'un objet = exactement ce que signaler() accepte : AAAA-MM-JJ/<chambre uuid>/<uuid>.jpg.
-- Règles (rôle authenticated, ce seau seulement) :
--   déposer : un employé actif, sous le jour de l'hôtel et une chambre qu'il a aujourd'hui ;
--   lire    : contrôleuse et direction, tout ; un employé, les photos qu'il a déposées ;
--   remplacer, supprimer : aucune règle, donc personne depuis le navigateur. anon : rien.
-- Fichier rejouable.

-- Seau -----------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signalements', 'signalements', false, 2097152, array['image/jpeg'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Dépôt permis ? ---------------------------------------------------------------------------
-- Vrai seulement si :
--   • la personne connectée est un employé actif (prive.moi() ne renvoie que les personnes actives) ;
--   • le nom vaut exactement <jour de l'hôtel>/<uuid de chambre en minuscules>/<uuid>.jpg
--     (une seule expression ancrée : ni dossier en trop, ni « .. », ni autre extension) ;
--   • cette chambre a un ménage aujourd'hui à son nom.
-- L'expression est vérifiée AVANT la conversion en uuid : un nom mal formé donne faux, jamais une erreur.
create or replace function prive.photo_deposable(p_nom text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jour date := public.aujourd_hui();
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'employe' then
    return false;
  end if;
  if p_nom is null or p_nom !~ (
    '^' || to_char(v_jour, 'YYYY-MM-DD')
    || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f-]{36}\.jpg$'
  ) then
    return false;
  end if;
  return exists (
    select 1 from public.menages
    where chambre_id = split_part(p_nom, '/', 2)::uuid
      and jour = v_jour
      and personne_id = v_moi.id
  );
end;
$$;

-- Appelée DANS les règles du stockage, qui s'exécutent avec le rôle de la requête : comme prive.moi() (0002).
revoke all on function prive.photo_deposable(text) from public, anon, authenticated;
grant execute on function prive.photo_deposable(text) to authenticated;

-- Règles sur storage.objects -----------------------------------------------------------------
drop policy if exists signalements_depot on storage.objects;
create policy signalements_depot on storage.objects for insert to authenticated
  with check (
    bucket_id = 'signalements'
    and prive.photo_deposable(name)
  );

-- owner_id : id du compte (texte) qui a déposé l'objet, posé par le service de stockage.
drop policy if exists signalements_lecture on storage.objects;
create policy signalements_lecture on storage.objects for select to authenticated
  using (
    bucket_id = 'signalements'
    and (
      (select (prive.moi()).role) in ('controleuse', 'direction')
      or (
        (select (prive.moi()).role) = 'employe'
        and owner_id = (select auth.uid())::text
      )
    )
  );

-- Pas de règle update ni delete : personne ne remplace ni ne supprime une photo depuis le navigateur.
drop policy if exists signalements_maj on storage.objects;
drop policy if exists signalements_suppression on storage.objects;
