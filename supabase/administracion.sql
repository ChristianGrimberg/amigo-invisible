begin;
create table amigo.site_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table amigo.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null default auth.uid(),
  event_id uuid references amigo.events(id) on delete set null,
  subject text not null check(char_length(btrim(subject)) between 1 and 100),
  message text not null check(char_length(btrim(message)) between 1 and 2000),
  status text not null default 'pendiente' check(status in ('pendiente','en revision','resuelto')),
  response text check(char_length(response) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index support_user_created on amigo.support_requests(user_id,created_at desc);
create table amigo.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  target uuid
);
alter table amigo.site_admins enable row level security;
alter table amigo.support_requests enable row level security;
alter table amigo.audit enable row level security;

create function amigo.capture_audit() returns trigger
language plpgsql security definer set search_path='' as $$
declare row_data jsonb; operation text;
begin
  row_data := case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if tg_table_name='members' and tg_op='UPDATE' then return null; end if;
  operation := tg_table_name||'.'||lower(tg_op);
  if tg_table_name='events' and tg_op='UPDATE' then
    if old.drawn_at is null and new.drawn_at is not null then operation:='events.draw'; end if;
  end if;
  insert into amigo.audit(actor,action,target) values(auth.uid(),operation,
    coalesce(row_data->>'id',row_data->>'user_id')::uuid);
  return null;
end $$;
revoke all on function amigo.capture_audit() from public, anon, authenticated;
create trigger audit_events after insert or update or delete on amigo.events for each row execute function amigo.capture_audit();
create trigger audit_members after insert on amigo.members for each row execute function amigo.capture_audit();
create trigger audit_profile after insert or update or delete on public.amigo_profiles for each row execute function amigo.capture_audit();
create trigger audit_support after insert or update on amigo.support_requests for each row execute function amigo.capture_audit();

create function public.amigo_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from amigo.site_admins where user_id=auth.uid())
$$;

create function public.amigo_support_create(p_subject text,p_message text,p_event uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare ticket uuid;
begin
  if auth.uid() is null or not exists(select 1 from auth.users where id=auth.uid()) then raise exception 'Iniciá sesión.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,0));
  if (select count(*) from amigo.support_requests where user_id=auth.uid() and created_at > now()-interval '1 day')>=10 then
    raise exception 'Alcanzaste el límite de pedidos por hoy.';
  end if;
  if p_event is not null and not exists (
    select 1 from amigo.events e where e.id=p_event
    and (e.drawn_at is null or amigo.today()<e.gift_date)
    and (e.owner_id=auth.uid() or exists(select 1 from amigo.members m
      where m.event_id=e.id and m.email=amigo.verified_email()))
  ) then raise exception 'Elegí un sorteo vigente en el que participes.'; end if;
  insert into amigo.support_requests(event_id,subject,message) values(p_event,btrim(p_subject),btrim(p_message))
    returning id into ticket;
  return ticket;
end $$;

create function public.amigo_support_mine(p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select s.subject,s.message,s.status,s.response,s.created_at,e.title as event
    from amigo.support_requests s left join amigo.events e on e.id=s.event_id
    where s.user_id=auth.uid() order by s.created_at desc,s.id desc
    limit 20 offset greatest(coalesce(p_offset,0),0)
  ) r
$$;

create function public.amigo_admin_data(p_view text,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare result jsonb; page_offset integer := greatest(coalesce(p_offset,0),0);
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  case p_view
  when 'users' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select u.id,coalesce(p.display_name,u.raw_user_meta_data->>'full_name','') as name,
        split_part(u.email,'@',1) as username,
        case when u.raw_app_meta_data->>'amigo_auth'='username' then 'Usuario' else coalesce(u.raw_app_meta_data->>'provider','Cuenta') end as method,
        u.created_at,u.last_sign_in_at
      from auth.users u left join public.amigo_profiles p on p.user_id=u.id
      order by u.created_at desc,u.id limit 20 offset page_offset
    ) r;
  when 'active','history' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select e.id,e.title,e.close_date,e.gift_date,e.capacity,e.drawn_at is not null as drawn,
        (select count(*) from amigo.members m where m.event_id=e.id) as count
      from amigo.events e
      where (e.drawn_at is not null and amigo.today()>=e.gift_date) = (p_view='history')
      order by e.gift_date,e.id limit 20 offset page_offset
    ) r;
  when 'support' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select s.id,s.subject,s.message,s.status,s.response,s.created_at,e.title as event,s.event_id,
        coalesce(p.display_name,split_part(u.email,'@',1),'Cuenta eliminada') as author
      from amigo.support_requests s
      left join amigo.events e on e.id=s.event_id
      left join auth.users u on u.id=s.user_id
      left join public.amigo_profiles p on p.user_id=u.id
      order by (s.status='resuelto'),s.created_at desc,s.id desc limit 20 offset page_offset
    ) r;
  when 'audit' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select log.at,log.action,log.target,coalesce(p.display_name,split_part(u.email,'@',1)) as actor
      from (select a.at,a.action,a.target,a.actor::text id from amigo.audit a
        union all
        select a.created_at,'auth.'||(a.payload->>'action'),null::uuid,a.payload->>'actor_id'
        from auth.audit_log_entries a
        where a.payload->>'action' in ('login','logout','user_signedup','user_deleted')
      ) log
      left join auth.users u on u.id::text=log.id
      left join public.amigo_profiles p on p.user_id=u.id
      order by log.at desc,log.target desc limit 20 offset page_offset
    ) r;
  else raise exception 'Vista desconocida.';
  end case;
  return result;
end $$;

create function public.amigo_admin_support(p_id uuid,p_status text,p_response text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  update amigo.support_requests set status=p_status,response=nullif(btrim(p_response),''),updated_at=now() where id=p_id;
  if not found then raise exception 'No encontramos el pedido.'; end if;
end $$;

create function public.amigo_admin_edit(p_id uuid,p_title text,p_close date,p_gift date,p_capacity integer) returns void
language plpgsql security definer set search_path='' as $$
declare e amigo.events; members integer;
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  select * into e from amigo.events where id=p_id for update;
  if not found or (e.drawn_at is not null and amigo.today()>=e.gift_date) then raise exception 'El sorteo ya no está vigente.'; end if;
  if e.drawn_at is not null then
    if p_close is distinct from e.close_date or p_gift is distinct from e.gift_date or p_capacity is distinct from e.capacity then
      raise exception 'Una vez realizado el sorteo, solo podés editar su título.';
    end if;
  else
    select count(*) into members from amigo.members where event_id=p_id;
    if (p_capacity is not null and p_capacity<members) or p_close is null or p_gift is null or p_close>=p_gift
    or (p_gift is distinct from e.gift_date and p_gift<=amigo.today()) then
      raise exception 'Revisá el cupo, el cierre y la fecha de entrega.';
    end if;
  end if;
  update amigo.events set title=btrim(p_title),close_date=p_close,gift_date=p_gift,capacity=p_capacity where id=p_id;
end $$;

revoke all on function public.amigo_is_admin(), public.amigo_support_create(text,text,uuid),
 public.amigo_support_mine(integer), public.amigo_admin_data(text,integer),
 public.amigo_admin_support(uuid,text,text), public.amigo_admin_edit(uuid,text,date,date,integer)
from public, anon, authenticated;
grant execute on function public.amigo_is_admin(), public.amigo_support_create(text,text,uuid),
 public.amigo_support_mine(integer), public.amigo_admin_data(text,integer),
 public.amigo_admin_support(uuid,text,text), public.amigo_admin_edit(uuid,text,date,date,integer)
to authenticated;
notify pgrst,'reload schema';
commit;
