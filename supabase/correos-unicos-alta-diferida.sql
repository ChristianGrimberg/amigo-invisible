-- Apply after correos-unicos.sql. Auth may write app metadata after inserting the user.
begin;
create or replace function public.amigo_claim_auth_email()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_email text;
  new_email text := nullif(lower(btrim(new.email)), '');
begin
  if tg_op = 'INSERT' then
    -- Read the final row, including metadata written later in the Auth transaction.
    select * into new from auth.users where id = new.id;
    if not found then return null; end if;
    new_email := nullif(lower(btrim(new.email)), '');
  end if;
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
drop trigger amigo_claim_auth_email on auth.users;
create constraint trigger amigo_claim_auth_email_insert
after insert on auth.users deferrable initially deferred
for each row execute function public.amigo_claim_auth_email();
create trigger amigo_claim_auth_email
after update of email on auth.users
for each row execute function public.amigo_claim_auth_email();
commit;
