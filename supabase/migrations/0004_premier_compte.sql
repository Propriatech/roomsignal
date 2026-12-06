-- RoomSignal · 0004 · Premier compte de direction, à l'abri des appels simultanés
-- Fichier rejouable.

-- Appelée uniquement par la fonction Edge `personnes` (clé de service), action `premier_compte`.
-- Crée la première personne (rôle direction) seulement si `personnes` est vide.
-- Le verrou EXCLUSIVE sur la table fait attendre un second appel simultané : quand il passe,
-- la table n'est plus vide et il renvoie null. Deux premiers comptes sont donc impossibles.
-- security invoker : la fonction n'a aucun droit de plus que celui qui l'appelle (service_role).
create or replace function public.premier_compte(p_prenom text, p_empreinte text)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  lock table public.personnes in exclusive mode;
  if exists (select 1 from public.personnes) then
    return null;
  end if;
  insert into public.personnes (prenom, role, code_empreinte)
  values (p_prenom, 'direction', p_empreinte)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.premier_compte(text, text) from public, anon, authenticated;
grant execute on function public.premier_compte(text, text) to service_role;
