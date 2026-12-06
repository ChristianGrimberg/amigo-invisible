-- Apply after participantes-manuales.sql and sorteos-paginados.sql.
begin;
alter table amigo.events add column link_enrollment boolean not null default true;
alter table amigo.events alter column link_enrollment set default false;
CREATE FUNCTION public.amigo_create_with_enrollment(p_title text, p_gift date, p_close date, p_capacity integer, p_link_enrollment boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare event_id uuid;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if p_close is null or p_gift is null or p_close <= amigo.today() or p_gift <= p_close then
    raise exception 'El cierre debe ser posterior a hoy y anterior a la entrega.';
  end if;
  insert into amigo.events(owner_id,title,gift_date,close_date,capacity,link_enrollment)
  values(auth.uid(),btrim(p_title),p_gift,p_close,p_capacity,coalesce(p_link_enrollment,false)) returning id into event_id;
  return event_id;
end $function$
;
revoke all on function public.amigo_create_with_enrollment(text,date,date,integer,boolean) from public,anon,authenticated;
grant execute on function public.amigo_create_with_enrollment(text,date,date,integer,boolean) to authenticated;
CREATE OR REPLACE FUNCTION public.amigo_get(p_event uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e amigo.events;
  own boolean;
  joined boolean;
  total integer;
  today date := amigo.today();
  email_address text := amigo.verified_email();
  show_all boolean;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event;
  if not found then raise exception 'No encontramos el sorteo.'; end if;
  own := e.owner_id = auth.uid();
  select count(*),coalesce(bool_or(m.email=email_address),false) into total,joined
    from amigo.members m where m.event_id=e.id;
  if not e.link_enrollment and not (own or joined) then raise exception 'No encontramos el sorteo.'; end if;
  show_all := e.drawn_at is not null and today >= e.gift_date and (own or joined);
  return jsonb_build_object(
    'link_enrollment',e.link_enrollment,'title',e.title,'owner',own,'joined',joined,'today',today,'email',email_address,
    'close',e.close_date,'gift',e.gift_date,'capacity',e.capacity,'total',total,'drawn',e.drawn_at is not null,
    'open',e.drawn_at is null and today < e.close_date and (e.capacity is null or total < e.capacity),
    'can_draw',own and e.drawn_at is null and today >= e.close_date and total >= 2,
    'can_add',own and e.drawn_at is null and today >= e.close_date,
    'recipient',(select r.full_name from amigo.members g
      join amigo.members r on r.event_id=g.event_id and r.id=g.recipient
      where g.event_id=e.id and g.email=email_address),
    'pairs',case when show_all then (select jsonb_agg(jsonb_build_array(g.full_name,r.full_name) order by g.full_name,g.id)
      from amigo.members g join amigo.members r on r.event_id=g.event_id and r.id=g.recipient
      where g.event_id=e.id) else null end
  );
end $function$
;
CREATE OR REPLACE FUNCTION public.amigo_resolve_code(p_code text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select e.id from amigo.events e
  where auth.uid() is not null and e.link_enrollment
    and e.join_code = upper(regexp_replace(p_code, '[-[:space:]]', '', 'g'))
$function$
;
CREATE OR REPLACE FUNCTION public.amigo_join(p_event uuid, p_name text, p_phone text, p_email text, p_manual boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e amigo.events; total integer; address text := lower(btrim(p_email));
begin
  if auth.uid() is null or p_manual is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found then raise exception 'No encontramos el sorteo.'; end if;
  if e.drawn_at is not null then raise exception 'El sorteo ya se hizo.'; end if;
  if p_manual then
    perform public.amigo_save_manual_member(p_event,null,p_name,p_email,p_phone);
    return;
  end if;
  if not e.link_enrollment then raise exception 'La inscripción la gestiona quien organiza el sorteo.'; end if;
  if amigo.today() >= e.close_date then
    raise exception 'La inscripción está cerrada.';
  elsif address is null or address is distinct from amigo.verified_email() then
    raise exception 'Usá el correo verificado de tu cuenta.';
  end if;
  if exists(select 1 from amigo.members where event_id=e.id and email=address) then
    return;
  end if;
  select count(*) into total from amigo.members where event_id=e.id;
  if e.capacity is not null and total >= e.capacity then
    raise exception 'El cupo ya se completó.';
  end if;
  insert into amigo.members(event_id, full_name, phone, email)
  values(e.id,btrim(p_name),btrim(p_phone),address);
end $function$;
CREATE OR REPLACE FUNCTION public.amigo_event_detail(p_event uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select detail || jsonb_build_object(
    'join_code', case when e.link_enrollment then e.join_code end,
    'can_add', e.owner_id = auth.uid() and e.drawn_at is null and amigo.today() < e.close_date,
    'manual_members', case when e.owner_id = auth.uid() and e.drawn_at is null and amigo.today() < e.close_date then (
      select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.full_name,'email',m.email,'phone',m.phone)
        order by lower(m.full_name),m.id),'[]'::jsonb)
      from amigo.members m where m.event_id=e.id and m.added_manually
    ) else null end,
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
$function$
;

CREATE OR REPLACE FUNCTION public.amigo_list_page(p_view text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with viewer as materialized (
    select auth.uid() as id, amigo.verified_email() as email, amigo.today() as today
  ), candidates as materialized (
    select e.id,e.title,e.gift_date,e.join_code,e.link_enrollment,e.drawn_at,e.close_date,e.capacity,v.today,v.email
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
        'link_enrollment',e.link_enrollment,'join_code',case when e.link_enrollment then e.join_code end,'gift',e.gift_date,'today',e.today,'drawn',e.drawn_at is not null,
        'open',e.drawn_at is null and e.today < e.close_date and (e.capacity is null or
          (select count(*) from amigo.members m where m.event_id=e.id) < e.capacity),
        'has_recipient',exists(select 1 from amigo.members m where m.event_id=e.id
          and m.email=e.email and m.recipient is not null)
      ) end order by e.gift_date,e.title,e.id),'[]'::jsonb))
  from visible e
$function$
;
notify pgrst,'reload schema';
commit;
