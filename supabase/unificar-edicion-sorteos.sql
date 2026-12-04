begin;
-- Aplicar después de ajustar-cupo-vigente.sql. El cierre de hoy ya está cerrado.
create or replace function public.amigo_admin_reschedule(
  p_id uuid, p_title text, p_close date, p_gift date, p_capacity integer, p_reset boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  e amigo.events;
  today date := amigo.today();
  enrolled integer;
begin
  if auth.uid() is null or public.amigo_is_admin() is not true then raise exception 'Acceso reservado a administración.'; end if;
  select * into e from amigo.events where id=p_id for update;
  if not found or (e.drawn_at is not null and today>=e.gift_date) then
    raise exception 'El sorteo ya no está vigente.';
  end if;
  if nullif(btrim(p_title),'') is null or length(btrim(p_title)) > 100 then
    raise exception 'Ingresá un título de hasta 100 caracteres.';
  end if;
  if p_close is null or p_gift is null or p_close>=p_gift
     or (p_close is distinct from e.close_date and p_close<today)
     or (p_gift is distinct from e.gift_date and p_gift<today) then
    raise exception 'Las fechas nuevas deben ser desde hoy y el cierre debe ser anterior a la entrega.';
  end if;
  if p_reset is null or (p_reset and (e.drawn_at is null or p_close=e.close_date))
     or (e.drawn_at is not null and p_close<>e.close_date and not p_reset) then
    raise exception 'Para reabrir un sorteo realizado, confirmá que se anulen las asignaciones.';
  end if;
  if p_capacity is distinct from e.capacity then
    select count(*) into enrolled from amigo.members where event_id=p_id;
    if (p_close=e.close_date and (e.drawn_at is not null or p_close<=today)) or (p_capacity is not null and p_capacity not between greatest(2,enrolled) and 50) then
      raise exception 'Ajustá el cierre para cambiar el cupo de un sorteo cerrado o realizado. El cupo fijo debe cubrir a los inscriptos y no superar 50.';
    end if;
  end if;
  if p_reset then
    update amigo.members set recipient=null where event_id=p_id and recipient is not null;
  end if;
  update amigo.events set title=btrim(p_title), close_date=p_close, gift_date=p_gift,
    capacity=p_capacity, drawn_at=case when p_reset then null else e.drawn_at end where id=p_id;
end $$;
revoke all on function public.amigo_admin_reschedule(uuid,text,date,date,integer,boolean) from public,anon;
grant execute on function public.amigo_admin_reschedule(uuid,text,date,date,integer,boolean) to authenticated;

create or replace function public.amigo_admin_edit(
  p_id uuid,p_title text,p_close date,p_gift date,p_capacity integer
) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.amigo_admin_reschedule(p_id,p_title,p_close,p_gift,p_capacity,false);
end $$;
revoke all on function public.amigo_admin_edit(uuid,text,date,date,integer) from public,anon;
grant execute on function public.amigo_admin_edit(uuid,text,date,date,integer) to authenticated;
notify pgrst,'reload schema';
commit;
