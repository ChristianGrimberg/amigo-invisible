begin;

CREATE OR REPLACE FUNCTION public.amigo_admin_data(p_view text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb; page_offset integer := greatest(coalesce(p_offset,0),0);
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  case p_view
  when 'database' then
    select jsonb_build_array(jsonb_build_object(
      'used_bytes',pg_database_size(current_database()),'plan','Free','limit_bytes',500000000
    )) into result;
  when 'users' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select u.id,coalesce(p.display_name,u.raw_user_meta_data->>'full_name','') as name,
        split_part(u.email,'@',1) as username,
        case when u.raw_app_meta_data->>'amigo_auth'='username' then 'Usuario' else coalesce(u.raw_app_meta_data->>'provider','Cuenta') end as method,
        coalesce(u.raw_app_meta_data->>'amigo_auth'='username'
          and u.email like '%@amigo-invisible.invalid'
          and not exists(select 1 from auth.identities i where i.user_id=u.id and i.provider<>'email'),false) as can_reset,
        coalesce(nullif(btrim(p.contact_email),''), case when lower(u.email) not like '%.invalid' then u.email end) as contact_email,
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
        coalesce(p.display_name,split_part(u.email,'@',1),'Cuenta eliminada') as author,p.avatar as author_avatar
      from amigo.support_requests s
      left join amigo.events e on e.id=s.event_id
      left join auth.users u on u.id=s.user_id
      left join public.amigo_profiles p on p.user_id=u.id
      order by (s.status='resuelto'),s.created_at desc,s.id desc limit 20 offset page_offset
    ) r;
  when 'audit' then
    select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into result from (
      select log.at,log.action,log.target,coalesce(p.display_name,split_part(u.email,'@',1)) as actor,p.avatar as actor_avatar
      from (select a.at,case when a.action in ('amigo_profiles.insert','amigo_profiles.update') and a.actor is not null and a.actor <> a.target
          then 'amigo_profiles.admin_update' else a.action end as action,a.target,a.actor::text id,'app:'||a.id::text as entry_id from amigo.audit a
        union all
        select a.created_at,'auth.'||(a.payload->>'action'),null::uuid,a.payload->>'actor_id','auth:'||a.id::text
        from auth.audit_log_entries a
        where a.payload->>'action' in ('login','logout','user_signedup','user_deleted')
      ) log
      left join auth.users u on u.id::text=log.id
      left join public.amigo_profiles p on p.user_id=u.id
      order by log.at desc,log.entry_id limit 20 offset page_offset
    ) r;
  else raise exception 'Vista desconocida.';
  end case;
  return result;
end $function$
;

create function public.amigo_panel_page(p_view text,p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  page_offset integer := greatest(0,least(coalesce(p_offset,0),2147483627));
  rows jsonb;
  has_more boolean := false;
begin
  if p_view = 'my_support' then
    rows := public.amigo_support_mine(page_offset);
    if jsonb_array_length(rows) = 20 then
      has_more := jsonb_array_length(public.amigo_support_mine(page_offset + 20)) > 0;
    end if;
  else
    rows := public.amigo_admin_data(p_view,page_offset);
    if jsonb_array_length(rows) = 20 then
      has_more := jsonb_array_length(public.amigo_admin_data(p_view,page_offset + 20)) > 0;
    end if;
  end if;
  return jsonb_build_object('rows',rows,'has_more',has_more);
end $$;

create function public.amigo_admin_profile(p_id uuid,p_name text,p_email text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  if nullif(btrim(p_name),'') is null or length(btrim(p_name)) > 100 then
    raise exception 'Ingresá un nombre de hasta 100 caracteres.';
  end if;
  if not exists(select 1 from auth.users where id=p_id) then raise exception 'No encontramos la cuenta.'; end if;
  insert into public.amigo_profiles(user_id,display_name,contact_email)
    values (p_id,btrim(p_name),lower(btrim(p_email)))
    on conflict (user_id) do update
      set display_name=excluded.display_name,contact_email=excluded.contact_email;
end $$;

create table amigo.support_replies (
  id bigint generated always as identity primary key,
  ticket_id uuid not null references amigo.support_requests(id) on delete cascade,
  from_support boolean not null,
  message text not null check (length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp()
);
create index support_replies_ticket_order on amigo.support_replies(ticket_id,id);
alter table amigo.support_replies enable row level security;
revoke all on amigo.support_replies from public,anon,authenticated;

insert into amigo.support_replies(ticket_id,from_support,message,created_at)
select id,true,response,updated_at from amigo.support_requests
where nullif(btrim(response),'') is not null;

create function public.amigo_support_thread(p_id uuid,p_after bigint default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not exists (
    select 1 from amigo.support_requests s where s.id=p_id
      and (s.user_id=auth.uid() or public.amigo_is_admin())
  ) then raise exception 'No encontramos el pedido.'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb) from (
    select id,from_support,message,created_at from amigo.support_replies
    where ticket_id=p_id and id > coalesce(p_after,0) order by id limit 51
  ) r);
end $$;

create function public.amigo_support_reply(p_id uuid,p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare current_status text;
begin
  select status into current_status from amigo.support_requests
    where id=p_id and user_id=auth.uid() for update;
  if not found then raise exception 'No encontramos el pedido.'; end if;
  insert into amigo.support_replies(ticket_id,from_support,message) values(p_id,false,btrim(p_message));
  update amigo.support_requests
    set status=case when current_status='resuelto' then 'pendiente' else current_status end,updated_at=now()
    where id=p_id;
end $$;

create or replace function public.amigo_admin_support(p_id uuid,p_status text,p_response text)
returns void language plpgsql security definer set search_path='' as $$
declare reply text := nullif(btrim(p_response),'');
begin
  if not public.amigo_is_admin() then raise exception 'Acceso reservado a administración.'; end if;
  update amigo.support_requests
    set status=p_status,response=coalesce(reply,response),updated_at=now() where id=p_id;
  if not found then raise exception 'No encontramos el pedido.'; end if;
  if reply is not null then
    insert into amigo.support_replies(ticket_id,from_support,message) values(p_id,true,reply);
  end if;
end $$;

revoke all on function public.amigo_panel_page(text,integer),public.amigo_admin_profile(uuid,text,text),
  public.amigo_support_thread(uuid,bigint),public.amigo_support_reply(uuid,text) from public,anon,authenticated;
grant execute on function public.amigo_panel_page(text,integer),public.amigo_admin_profile(uuid,text,text),
  public.amigo_support_thread(uuid,bigint),public.amigo_support_reply(uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
