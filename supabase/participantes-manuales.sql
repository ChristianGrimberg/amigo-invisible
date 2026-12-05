-- Apply after avatares-participantes.sql and administracion.sql.
begin;
alter table amigo.members add column added_manually boolean not null default false;
alter table amigo.members alter column phone drop not null;
alter table amigo.members add constraint members_phone_required check (added_manually or phone is not null);
create function public.amigo_save_manual_member(
  p_event uuid, p_member uuid, p_name text, p_email text, p_phone text
) returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  address text := lower(btrim(p_email));
  member_name text := btrim(regexp_replace(p_name,'[[:space:]]+',' ','g'));
  member_phone text := nullif(btrim(p_phone),'');
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id <> auth.uid() then raise exception 'Solo quien organiza puede gestionar las altas manuales.'; end if;
  if e.drawn_at is not null or amigo.today() >= e.close_date then raise exception 'La inscripción está cerrada.'; end if;
  if address is null or length(address)>254 or address !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or address like '%.invalid' then raise exception 'Ingresá un correo electrónico válido.'; end if;
  if member_name is null or length(member_name)>120 or member_name !~ '[^[:space:]]+[[:space:]]+[^[:space:]]' then
    raise exception 'Ingresá el nombre y apellido del participante.';
  end if;
  if member_phone is not null and (member_phone !~ '^[+0-9 ().-]{6,35}$'
    or length(regexp_replace(member_phone,'[^0-9]','','g')) not between 6 and 20) then
    raise exception 'Ingresá un celular válido o dejalo vacío.';
  end if;
  if exists(select 1 from amigo.members m where m.event_id=e.id and lower(m.email)=address
    and m.id is distinct from p_member) then raise exception 'Ese correo ya está inscripto.'; end if;

  if p_member is null then
    if e.capacity is not null and (select count(*) from amigo.members where event_id=e.id)>=e.capacity then
      raise exception 'El cupo ya se completó.';
    end if;
    insert into amigo.members(event_id,full_name,phone,email,added_manually)
      values(e.id,member_name,member_phone,address,true);
  else
    update amigo.members set full_name=member_name,phone=member_phone,email=address
      where event_id=e.id and id=p_member and added_manually;
    if not found then raise exception 'No encontramos ese participante agregado manualmente.'; end if;
    insert into amigo.audit(actor,action,target) values(auth.uid(),'members.manual_update',p_member);
  end if;
end $$;
revoke all on function public.amigo_save_manual_member(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.amigo_save_manual_member(uuid,uuid,text,text,text) to authenticated;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.amigo_event_detail(p_event uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select detail || jsonb_build_object(
    'join_code', e.join_code,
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
notify pgrst,'reload schema';
commit;
