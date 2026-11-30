begin;
alter table amigo.events
  add column join_code text not null
  default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  add constraint events_join_code_unique unique (join_code),
  add constraint events_join_code_format check (join_code ~ '^[0-9A-F]{12}$');

create function public.amigo_resolve_code(p_code text) returns uuid
language sql stable security definer set search_path = '' as $$
  select e.id from amigo.events e
  where auth.uid() is not null
    and e.join_code = upper(regexp_replace(p_code, '[-[:space:]]', '', 'g'))
$$;
revoke all on function public.amigo_resolve_code(text) from public, anon, authenticated;
grant execute on function public.amigo_resolve_code(text) to authenticated;

create or replace function public.amigo_event_detail(p_event uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select detail || jsonb_build_object(
    'join_code', e.join_code,
    'draw_date', (e.drawn_at at time zone 'America/Argentina/Buenos_Aires')::date,
    'participants', case when (detail->>'owner')::boolean or (detail->>'joined')::boolean then (
      select coalesce(jsonb_agg(m.full_name order by lower(m.full_name), m.id), '[]'::jsonb)
      from amigo.members m where m.event_id = p_event
    ) else null end,
    'participant_profiles', case when (detail->>'owner')::boolean or (detail->>'joined')::boolean then (
      select coalesce(jsonb_agg(jsonb_build_object('name', m.full_name, 'avatar', profile.avatar)
        order by lower(m.full_name), m.id), '[]'::jsonb)
      from amigo.members m
      left join auth.users account on lower(account.email) = m.email and account.email_confirmed_at is not null
      left join public.amigo_profiles profile on profile.user_id = account.id
      where m.event_id = p_event
    ) else null end
  )
  from public.amigo_get(p_event) as result(detail)
  join amigo.events e on e.id = p_event
  where auth.uid() is not null
$$;
revoke all on function public.amigo_event_detail(uuid) from public, anon, authenticated;
grant execute on function public.amigo_event_detail(uuid) to authenticated;

create or replace function public.amigo_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'join_code', e.join_code, 'title', e.title, 'gift', e.gift_date, 'today', viewer.today,
    'drawn', e.drawn_at is not null,
    'open', e.drawn_at is null and viewer.today < e.close_date and (e.capacity is null or members.total < e.capacity),
    'has_recipient', members.has_recipient,
    'historical', e.drawn_at is not null and viewer.today >= e.gift_date
  ) order by e.gift_date,e.title),'[]'::jsonb)
  from amigo.events e
  cross join (select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today) viewer
  cross join lateral (
    select count(*) as total,
      coalesce(bool_or(m.email = viewer.email),false) as joined,
      coalesce(bool_or(m.email = viewer.email and m.recipient is not null),false) as has_recipient
    from amigo.members m where m.event_id = e.id
  ) members
  where viewer.id is not null and (e.owner_id = viewer.id or members.joined)
$$;

notify pgrst, 'reload schema';
commit;
