-- El `requestId` de un correo del directorio es de su club (#33, RF-3 del
-- PRD `docs/prd/v1-aislamiento-dos-clubes.md`).
--
-- `0059` lo hizo único en toda la tabla, y `reserve_directory_email_quota`
-- buscaba el duplicado sin mirar el club. Con un id que ya usó el club B, el
-- Admin de A recibía un 409 en vez del 200 de un id inventado: el id de otro
-- club no respondía como uno que no existe. Ahora el duplicado es el mismo id
-- en el mismo club.
--
-- Migración nueva y no edición de `0059`: producción reaplica el histórico
-- entero, y `0059` vuelve a dejar su versión de la función antes de que esta
-- la sustituya. Cada paso se puede repetir sobre una base con filas.
--
-- El cupo se sigue contando entre todos los clubes: eso es del #34.

alter table public.directory_email_sends
  drop constraint if exists directory_email_sends_request_id_key;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conrelid = 'public.directory_email_sends'::regclass
       and conname = 'directory_email_sends_club_request_key'
  ) then
    alter table public.directory_email_sends
      add constraint directory_email_sends_club_request_key
      unique (club_id, request_id);
  end if;
end;
$$;

-- La misma función que en `0059`, con el club en la búsqueda del duplicado.
-- El cerrojo sigue siendo uno para toda la tabla, porque el cupo también lo
-- es: dos envíos a la vez con el mismo id en el mismo club se ponen en fila y
-- el segundo ve la fila del primero.
create or replace function public.reserve_directory_email_quota(
  target_club_id uuid,
  sender_user_id uuid,
  send_request_id uuid,
  recipient_count integer,
  quota_limit integer,
  window_start timestamptz
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  used integer;
  new_send_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('public.directory_email_sends'));

  if exists (
    select 1 from public.directory_email_sends s
     where s.club_id = target_club_id
       and s.request_id = send_request_id
  ) then
    return jsonb_build_object('outcome', 'duplicate');
  end if;

  used := public.count_directory_emails_since(window_start);
  if recipient_count > quota_limit - used then
    return jsonb_build_object(
      'outcome', 'exceeded',
      'remaining', greatest(quota_limit - used, 0));
  end if;

  insert into public.directory_email_sends
    (club_id, sender_id, request_id, reserved_count)
  values (target_club_id, sender_user_id, send_request_id, recipient_count)
  returning id into new_send_id;

  return jsonb_build_object('outcome', 'reserved', 'send_id', new_send_id);
end;
$$;

-- `create or replace` conserva los privilegios de la función que sustituye,
-- pero se repiten para que esta migración no dependa de lo que dejó `0059`.
revoke all on function public.reserve_directory_email_quota(
  uuid, uuid, uuid, integer, integer, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_directory_email_quota(
  uuid, uuid, uuid, integer, integer, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
