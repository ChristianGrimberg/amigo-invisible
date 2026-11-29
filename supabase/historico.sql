create or replace function public.amigo_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'title', e.title, 'gift', e.gift_date, 'today', viewer.today,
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
