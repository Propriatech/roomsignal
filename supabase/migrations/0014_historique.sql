-- RoomSignal · 0014 · Historique des jours passés (direction seulement).
-- Fichier rejouable (create or replace ; droits reposés à la fin).
--
-- historique(p_jours) renvoie un tableau JSON, un objet par jour, du plus récent au plus ancien :
--   • seulement les jours STRICTEMENT avant aujourd'hui (fuseau de l'hôtel) ayant au moins une ligne `menages` ;
--   • les p_jours plus récents de ces jours (p_jours ramené entre 1 et 90 ; null → 30) ;
--   • aucun jour → [].
-- Un jour :
--   { jour 'AAAA-MM-JJ', departs, recouches, total, faites (termine ou controle), controlees,
--     non_faites (restées « à faire » : la journée est figée à minuit), fin (dernier termine_a, horodatage ISO, ou null),
--     note_moyenne (moyenne des notes, 1 décimale, ou null), reprises (lignes avec reprise_a : une chambre renvoyée
--     puis refaite garde reprise_a, elle compte donc comme reprise),
--     personnes: [{ prenom, chambres, faites, fin, note_moyenne }] triées par prénom,
--     signalements: [{ numero, motifs, detail, photo_chemin, prenom, cree_a }] du plus ancien au plus récent }
-- Une personne désactivée depuis, ou une chambre retirée depuis, apparaît quand même (prénom, numéro) :
-- les lignes passées ne sont jamais effacées, seules `active` change.

create or replace function public.historique(p_jours int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_moi public.personnes;
  v_jours int := least(greatest(coalesce(p_jours, 30), 1), 90);
  v_resultat jsonb;
begin
  select * into v_moi from prive.moi();
  if v_moi.id is null or v_moi.role <> 'direction' then
    raise exception 'Réservé à la direction.' using errcode = '42501';
  end if;

  with jours as (
    select m.jour
    from public.menages m
    where m.jour < public.aujourd_hui()
    group by m.jour
    order by m.jour desc
    limit v_jours
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'jour', to_char(j.jour, 'YYYY-MM-DD'),
        'departs', t.departs,
        'recouches', t.recouches,
        'total', t.total,
        'faites', t.faites,
        'controlees', t.controlees,
        'non_faites', t.non_faites,
        'fin', t.fin,
        'note_moyenne', t.note_moyenne,
        'reprises', t.reprises,
        'personnes', coalesce(p.liste, '[]'::jsonb),
        'signalements', coalesce(s.liste, '[]'::jsonb)
      )
      order by j.jour desc
    ),
    '[]'::jsonb
  )
  into v_resultat
  from jours j
  -- Totaux du jour.
  cross join lateral (
    select
      count(*) filter (where m.type = 'depart') as departs,
      count(*) filter (where m.type = 'recouche') as recouches,
      count(*) as total,
      count(*) filter (where m.statut in ('termine', 'controle')) as faites,
      count(*) filter (where m.statut = 'controle') as controlees,
      count(*) filter (where m.statut = 'afaire') as non_faites,
      max(m.termine_a) as fin,
      round(avg(m.note), 1) as note_moyenne,
      count(*) filter (where m.reprise_a is not null) as reprises
    from public.menages m
    where m.jour = j.jour
  ) t
  -- Par personne (même désactivée depuis).
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'prenom', x.prenom,
        'chambres', x.chambres,
        'faites', x.faites,
        'fin', x.fin,
        'note_moyenne', x.note_moyenne
      )
      order by x.prenom, x.id
    ) as liste
    from (
      select
        pe.id,
        pe.prenom,
        count(*) as chambres,
        count(*) filter (where m.statut in ('termine', 'controle')) as faites,
        max(m.termine_a) as fin,
        round(avg(m.note), 1) as note_moyenne
      from public.menages m
      join public.personnes pe on pe.id = m.personne_id
      where m.jour = j.jour
      group by pe.id, pe.prenom
    ) x
  ) p
  -- Signalements du jour (chambre retirée depuis : son numéro reste).
  cross join lateral (
    select jsonb_agg(
      jsonb_build_object(
        'numero', c.numero,
        'motifs', sg.motifs,
        'detail', sg.detail,
        'photo_chemin', sg.photo_chemin,
        'prenom', pe.prenom,
        'cree_a', sg.cree_a
      )
      order by sg.cree_a, sg.id
    ) as liste
    from public.signalements sg
    join public.chambres c on c.id = sg.chambre_id
    left join public.personnes pe on pe.id = sg.personne_id
    where sg.jour = j.jour
  ) s;

  return v_resultat;
end;
$$;

revoke all on function public.historique(int) from public, anon;
grant execute on function public.historique(int) to authenticated;
