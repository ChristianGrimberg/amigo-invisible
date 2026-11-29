begin;
create schema if not exists amigo;
revoke all on schema amigo from public, anon, authenticated;

create table amigo.events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  gift_date date not null,
  close_date date not null check (close_date < gift_date),
  capacity integer check (capacity between 2 and 50),
  drawn_at timestamptz
);
create table amigo.members (
  event_id uuid not null references amigo.events(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  full_name text not null check (full_name ~ '[^[:space:]]+[[:space:]]+[^[:space:]]' and char_length(full_name) <= 120),
  phone text not null check (phone ~ '^[+0-9 ().-]{6,35}$' and char_length(regexp_replace(phone,'[^0-9]','','g')) between 6 and 20),
  email text not null check (email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' and char_length(email) <= 254),
  recipient uuid,
  primary key (event_id, id),
  unique (event_id, email),
  unique (event_id, recipient),
  foreign key (event_id, recipient) references amigo.members(event_id, id),
  check (id <> recipient)
);
alter table amigo.events enable row level security;
alter table amigo.members enable row level security;

create function amigo.today() returns date language sql stable
set search_path = ''
as $$ select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

create function amigo.verified_email() returns text language sql stable
set search_path = ''
as $$
  select lower(email) from auth.users
  where id = auth.uid() and email_confirmed_at is not null
$$;

create function public.amigo_create(p_title text, p_gift date, p_close date, p_capacity integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare event_id uuid;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  if p_close is null or p_gift is null or p_close <= amigo.today() or p_gift <= p_close then
    raise exception 'El cierre debe ser posterior a hoy y anterior a la entrega.';
  end if;
  insert into amigo.events(owner_id,title,gift_date,close_date,capacity)
  values(auth.uid(),btrim(p_title),p_gift,p_close,p_capacity) returning id into event_id;
  return event_id;
end $$;

create function public.amigo_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',e.id,'title',e.title) order by e.gift_date,e.title),'[]'::jsonb)
  from amigo.events e
  where auth.uid() is not null and (e.owner_id = auth.uid() or exists (
    select 1 from amigo.members m where m.event_id=e.id and m.email=amigo.verified_email()
  ))
$$;

create function public.amigo_get(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
  show_all := e.drawn_at is not null and today >= e.gift_date and (own or joined);
  return jsonb_build_object(
    'title',e.title,'owner',own,'joined',joined,'today',today,'email',email_address,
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
end $$;

create function public.amigo_join(p_event uuid, p_name text, p_phone text, p_email text, p_manual boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare e amigo.events; total integer; address text := lower(btrim(p_email));
begin
  if auth.uid() is null or p_manual is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found then raise exception 'No encontramos el sorteo.'; end if;
  if e.drawn_at is not null then raise exception 'El sorteo ya se hizo.'; end if;
  if p_manual then
    if e.owner_id <> auth.uid() or amigo.today() < e.close_date then
      raise exception 'Solo quien organiza puede sumar personas una vez cerrada la inscripción.';
    end if;
  elsif amigo.today() >= e.close_date then
    raise exception 'La inscripción está cerrada.';
  elsif address is null or address is distinct from amigo.verified_email() then
    raise exception 'Usá el correo verificado de tu cuenta.';
  end if;
  if exists(select 1 from amigo.members where event_id=e.id and email=address) then
    if p_manual then raise exception 'Ese correo ya está inscripto.'; end if;
    return;
  end if;
  select count(*) into total from amigo.members where event_id=e.id;
  if not p_manual and e.capacity is not null and total >= e.capacity then
    raise exception 'El cupo ya se completó.';
  end if;
  insert into amigo.members(event_id, full_name, phone, email)
  values(e.id,btrim(p_name),btrim(p_phone),address);
end $$;

create function public.amigo_draw(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare e amigo.events; people uuid[]; n integer;
begin
  if auth.uid() is null then raise exception 'Iniciá sesión.'; end if;
  select * into e from amigo.events where id=p_event for update;
  if not found or e.owner_id <> auth.uid() then raise exception 'Solo quien organiza puede sortear.'; end if;
  if e.drawn_at is not null then raise exception 'El sorteo ya se hizo.'; end if;
  if amigo.today() < e.close_date then raise exception 'Todavía no llegó la fecha de cierre.'; end if;
  select array_agg(id order by gen_random_uuid()) into people from amigo.members where event_id=e.id;
  n := coalesce(cardinality(people),0);
  if n < 2 then raise exception 'Necesitás al menos dos personas.'; end if;
  -- Un ciclo aleatorio garantiza que cada persona dé y reciba exactamente un regalo.
  update amigo.members m set recipient=people[1 + (s.i % n)]
  from generate_subscripts(people,1) s(i) where m.event_id=e.id and m.id=people[s.i];
  update amigo.events set drawn_at=now() where id=e.id;
end $$;

revoke all on function public.amigo_create(text,date,date,integer), public.amigo_list(),
  public.amigo_get(uuid), public.amigo_join(uuid,text,text,text,boolean), public.amigo_draw(uuid)
from public, anon, authenticated;
grant execute on function public.amigo_create(text,date,date,integer), public.amigo_list(),
  public.amigo_get(uuid), public.amigo_join(uuid,text,text,text,boolean), public.amigo_draw(uuid)
to authenticated;
notify pgrst, 'reload schema';
commit;
