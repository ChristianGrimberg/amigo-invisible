begin;
create or replace function public.amigo_recipient(p_event uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', recipient.full_name, 'avatar', profile.avatar)
  from amigo.events e
  join amigo.members giver on giver.event_id=e.id and giver.email=amigo.verified_email()
  join amigo.members recipient on recipient.event_id=e.id and recipient.id=giver.recipient
  left join auth.users account on lower(account.email)=recipient.email and account.email_confirmed_at is not null
  left join public.amigo_profiles profile on profile.user_id=account.id
  where e.id=p_event and e.drawn_at is not null and auth.uid() is not null
$$;
revoke all on function public.amigo_recipient(uuid) from public, anon, authenticated;
grant execute on function public.amigo_recipient(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
