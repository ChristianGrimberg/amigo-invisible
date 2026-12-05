-- Install after the migration that adds amigo_profiles.contact_email.
begin;
lock table auth.users, public.amigo_profiles in share row exclusive mode;

create table public.amigo_email_claims (
  email text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  login_email boolean not null,
  contact_email boolean not null
);
alter table public.amigo_email_claims enable row level security;
revoke all on public.amigo_email_claims from public, anon, authenticated;

create function public.amigo_set_email_claim(
  p_user uuid, p_old text, p_new text, p_login boolean
) returns void language plpgsql set search_path = '' as $$
begin
  if p_old is not distinct from p_new then return; end if;
  if p_old is not null then
    update public.amigo_email_claims
      set login_email = login_email and not p_login,
          contact_email = contact_email and p_login
      where email = p_old and user_id = p_user;
    delete from public.amigo_email_claims
      where email = p_old and user_id = p_user and not login_email and not contact_email;
  end if;
  if p_new is not null then
    insert into public.amigo_email_claims as c (email, user_id, login_email, contact_email)
      values (p_new, p_user, p_login, not p_login)
      on conflict (email) do update
      set login_email = c.login_email or excluded.login_email,
          contact_email = c.contact_email or excluded.contact_email
      where c.user_id = excluded.user_id;
    if not found then
      raise exception 'amigo_email_taken' using errcode = '23505';
    end if;
  end if;
end;
$$;
revoke all on function public.amigo_set_email_claim(uuid,text,text,boolean) from public, anon, authenticated;

insert into public.amigo_email_claims
select lower(btrim(email)), id, true, false from auth.users
where nullif(btrim(email), '') is not null and lower(btrim(email)) not like '%.invalid';

do $$
declare p record;
begin
  for p in select user_id, contact_email from public.amigo_profiles where contact_email is not null loop
    perform public.amigo_set_email_claim(p.user_id, null, lower(btrim(p.contact_email)), false);
  end loop;
end;
$$;

alter table public.amigo_profiles add constraint amigo_profiles_contact_required check (
  contact_email is not null and length(btrim(contact_email)) <= 254
  and btrim(contact_email) ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
  and lower(btrim(contact_email)) not like '%.invalid'
) not valid;

create function public.amigo_claim_profile_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform public.amigo_set_email_claim(old.user_id, lower(btrim(old.contact_email)), null, false);
    return old;
  end if;
  perform public.amigo_set_email_claim(new.user_id,
    case when tg_op = 'UPDATE' then lower(btrim(old.contact_email)) end,
    lower(btrim(new.contact_email)), false);
  return new;
end;
$$;
revoke all on function public.amigo_claim_profile_email() from public, anon, authenticated;
create trigger amigo_claim_profile_email
after insert or update of contact_email or delete on public.amigo_profiles
for each row execute function public.amigo_claim_profile_email();

create function public.amigo_claim_auth_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_email text;
  new_email text := nullif(lower(btrim(new.email)), '');
begin
  if tg_op = 'UPDATE' then
    old_email := nullif(lower(btrim(old.email)), '');
    if old_email like '%.invalid' then old_email := null; end if;
  end if;
  if new.raw_app_meta_data ->> 'amigo_auth' = 'username' and tg_op = 'INSERT' then
    insert into public.amigo_profiles (user_id, display_name, contact_email)
    values (new.id, split_part(new.email, '@', 1),
      nullif(lower(btrim(new.raw_user_meta_data ->> 'amigo_signup_email')), ''));
  elsif tg_op = 'INSERT' and (new_email is null or new_email like '%.invalid') then
    raise exception 'amigo_email_required' using errcode = '23514';
  end if;
  if new_email like '%.invalid' then new_email := null; end if;
  perform public.amigo_set_email_claim(new.id, old_email, new_email, true);
  return new;
end;
$$;
revoke all on function public.amigo_claim_auth_email() from public, anon, authenticated;
create trigger amigo_claim_auth_email
after insert or update of email on auth.users
for each row execute function public.amigo_claim_auth_email();

create function public.amigo_email_in_use(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.amigo_email_claims where email = lower(btrim(p_email)));
$$;
revoke all on function public.amigo_email_in_use(text) from public, anon, authenticated;
grant execute on function public.amigo_email_in_use(text) to service_role;
commit;
