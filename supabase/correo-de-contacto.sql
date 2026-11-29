alter table public.amigo_profiles add column if not exists contact_email text
check (contact_email is null or (char_length(contact_email) <= 254 and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'));
notify pgrst, 'reload schema';
