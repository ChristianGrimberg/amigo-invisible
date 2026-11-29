create or replace function public.amigo_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'title',e.title,'gift',e.gift_date,
    'historical',e.drawn_at is not null and amigo.today() >= e.gift_date
  ) order by e.gift_date,e.title),'[]'::jsonb)
  from amigo.events e
  where auth.uid() is not null and (e.owner_id = auth.uid() or exists (
    select 1 from amigo.members m where m.event_id=e.id and m.email=amigo.verified_email()
  ))
$$;