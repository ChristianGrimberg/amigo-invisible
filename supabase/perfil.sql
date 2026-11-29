begin;
create table public.amigo_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 100),
  avatar text check (char_length(avatar) <= 45000 and avatar ~ '^data:image/webp;base64,[A-Za-z0-9+/]+={0,2}$')
);
alter table public.amigo_profiles enable row level security;
revoke all on public.amigo_profiles from public, anon, authenticated;
grant select, insert, update on public.amigo_profiles to authenticated;
create policy amigo_profile_select on public.amigo_profiles for select to authenticated using ((select auth.uid()) = user_id);
create policy amigo_profile_insert on public.amigo_profiles for insert to authenticated with check ((select auth.uid()) = user_id);
create policy amigo_profile_update on public.amigo_profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create function public.amigo_delete_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  account_id uuid := auth.uid();
  account_email text;
begin
  if account_id is null or not exists (
    select 1 from auth.sessions where id = (auth.jwt()->>'session_id')::uuid and user_id = account_id
  ) then raise exception 'Volvé a iniciar sesión para eliminar tu cuenta.'; end if;
  select amigo.verified_email() into account_email;
  perform 1 from amigo.events e where e.owner_id=account_id or exists (
    select 1 from amigo.members m where m.event_id=e.id and m.email=account_email
  ) order by e.id for update;
  delete from amigo.events where owner_id=account_id;
  delete from amigo.members m using amigo.events e
    where m.event_id=e.id and m.email=account_email and e.drawn_at is null;
  update amigo.members m set full_name='Cuenta eliminada', phone='000000',
    email=m.id::text||'@deleted.invalid'
    from amigo.events e where m.event_id=e.id and m.email=account_email;
  delete from auth.users where id=account_id;
end $$;
revoke all on function public.amigo_delete_account() from public, anon, authenticated;
grant execute on function public.amigo_delete_account() to authenticated;
notify pgrst, 'reload schema';
commit;
