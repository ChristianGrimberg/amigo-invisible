-- Instalar después de codigos-de-sorteo.sql y antes de publicar el cliente.
create or replace function public.amigo_list_page(p_view text, p_offset integer default 0)
returns jsonb language sql stable security definer set search_path = '' as $$
  with viewer as materialized (
    select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today
  ), candidates as materialized (
    select e.id,e.title,e.gift_date,e.join_code,e.drawn_at,e.close_date,e.capacity,v.today,v.email
    from amigo.events e cross join viewer v
    where v.id is not null and p_view in ('workspace','history','support')
      and (e.owner_id = v.id or exists (
        select 1 from amigo.members m where m.event_id=e.id and m.email=v.email
      ))
      -- Mantener la clasificación antes del límite para todos los consumidores.
      and (e.drawn_at is not null and v.today >= e.gift_date) = (p_view = 'history')
    order by e.gift_date,e.title,e.id limit 21 offset greatest(p_offset,0)
  ), visible as (
    select * from candidates order by gift_date,title,id limit 20
  )
  select jsonb_build_object('has_more',(select count(*) > 20 from candidates),
    'rows',coalesce(jsonb_agg(
      jsonb_build_object('id',e.id,'title',e.title) ||
      case when p_view='support' then '{}'::jsonb else jsonb_build_object(
        'join_code',e.join_code,'gift',e.gift_date,'today',e.today,'drawn',e.drawn_at is not null,
        'open',e.drawn_at is null and e.today < e.close_date and (e.capacity is null or
          (select count(*) from amigo.members m where m.event_id=e.id) < e.capacity),
        'has_recipient',exists(select 1 from amigo.members m where m.event_id=e.id
          and m.email=e.email and m.recipient is not null)
      ) end order by e.gift_date,e.title,e.id),'[]'::jsonb))
  from visible e
$$;
revoke all on function public.amigo_list_page(text,integer) from public,anon;
grant execute on function public.amigo_list_page(text,integer) to authenticated;
