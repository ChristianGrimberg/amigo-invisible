begin;
create table if not exists amigo.signup_limits (
  bucket bigint primary key,
  attempts integer not null
);
alter table amigo.signup_limits enable row level security;
create or replace function public.amigo_signup_budget() returns boolean
language plpgsql security definer set search_path='' as $$
declare
  slot bigint := floor(extract(epoch from now()) / 60);
  attempts_used integer;
begin
  insert into amigo.signup_limits as quota(bucket,attempts) values(slot,1)
    on conflict(bucket) do update set attempts=quota.attempts+1 where quota.attempts<15
    returning attempts into attempts_used;
  delete from amigo.signup_limits where bucket < slot-10;
  return attempts_used is not null;
end $$;
revoke all on function public.amigo_signup_budget() from public, anon, authenticated;
grant execute on function public.amigo_signup_budget() to service_role;
notify pgrst,'reload schema';
commit;
