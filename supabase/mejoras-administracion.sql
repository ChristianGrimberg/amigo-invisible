begin;
create or replace function public.amigo_support_mine(p_offset integer default 0) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) from (
    select s.id,s.subject,s.message,s.status,s.response,s.created_at,e.title as event
    from amigo.support_requests s left join amigo.events e on e.id=s.event_id
    where s.user_id=auth.uid() order by s.created_at desc,s.id desc
    limit 20 offset greatest(coalesce(p_offset,0),0)
  ) r
$$;

create or replace function public.amigo_admin_data(p_view text,p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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

create function public.amigo_log_password_reset(p_actor uuid,p_target uuid) returns void
language sql security definer set search_path='' as $$
  insert into amigo.audit(actor,action,target)
  values(p_actor,'auth.password_reset_by_admin',p_target)
$$;
revoke all on function public.amigo_log_password_reset(uuid,uuid) from public, anon, authenticated;
grant execute on function public.amigo_log_password_reset(uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
