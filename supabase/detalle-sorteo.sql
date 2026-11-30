begin;
create or replace function public.amigo_event_detail(p_event uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select detail || jsonb_build_object(
    'draw_date', (e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
    'participants', case when (detail->>'owner')::boolean or (detail->>'joined')::boolean then (
      select coalesce(jsonb_agg(m.full_name order by lower(m.full_name), m.id), '[]'::jsonb)
      from amigo.members m where m.event_id = p_event
    ) else null end
  )
  from public.amigo_get(p_event) as result(detail)
  join amigo.events e on e.id = p_event
  where auth.uid() is not null
$$;
revoke all on function public.amigo_event_detail(uuid) from public, anon, authenticated;
grant execute on function public.amigo_event_detail(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
