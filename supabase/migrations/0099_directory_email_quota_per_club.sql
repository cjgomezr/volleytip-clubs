-- El cupo de correos del directorio es de cada club (#34, RF-2 del PRD
-- `docs/prd/v1-aislamiento-dos-clubes.md`: "los números son los de A solo").
--
-- `0059` contaba entre todos los clubes, porque el cupo era de la única
-- cuenta de Resend. Con dos clubes eso es una fuga: el `remaining` de A
-- bajaba cuando B mandaba correos, y un club que gastaba el cupo dejaba a los
-- demás sin poder escribir.
--
-- Ahora hay dos límites y los dos llegan como datos:
--   - el cupo del club, que es el que el club ve y gasta;
--   - el tope de toda la plataforma, que protege la cuenta de Resend. No se
--     enseña: al llegar a él la reserva contesta sin ninguna cifra.
--
-- Migración nueva y no edición de `0059` ni de `0098`: producción reaplica el
-- histórico entero, y cada una vuelve a dejar su versión antes de que esta la
-- sustituya. Cada paso se puede repetir sobre una base con filas.

-- La misma regla de conteo que `count_directory_emails_since`, para un solo
-- club: lo que salió si el envío terminó, y lo reservado si no.
create or replace function public.count_club_directory_emails_since(
  target_club_id uuid,
  window_start timestamptz
)
  returns integer
  language sql
  stable
  security definer
  set search_path = ''
as $$
  select coalesce(sum(coalesce(s.sent_count, s.reserved_count)), 0)::integer
    from public.directory_email_sends s
   where s.club_id = target_club_id
     and s.created_at >= window_start;
$$;

-- `count_directory_emails_since` se queda como la cuenta de toda la
-- plataforma, y ya sólo la usa la reserva de abajo para el tope. El servidor
-- deja de poder llamarla: lo que cuenta no es de ningún club y no se enseña.
revoke all on function public.count_directory_emails_since(timestamptz)
  from public, anon, authenticated, service_role;

-- La reserva de `0098` recibía un solo límite. Con otro argumento es otra
-- función, así que la vieja se quita: quien la llamara seguiría contando
-- entre todos los clubes.
drop function if exists public.reserve_directory_email_quota(
  uuid, uuid, uuid, integer, integer, timestamptz);

-- Contar y apuntar siguen yendo juntos y bajo un cerrojo de toda la tabla:
-- el tope es de todos los clubes, así que dos clubes que piden a la vez la
-- última plaza se ponen en fila y el segundo ya ve lo que reservó el primero.
--
-- El cupo del club se mira antes que el tope: quien gastó el suyo recibe su
-- propia cifra, que es lo único que le toca saber.
--
-- Devuelve `{"outcome":"reserved","send_id":…}`, `{"outcome":"exceeded",
-- "remaining":n}` con lo que le queda al club, `{"outcome":"duplicate"}` o
-- `{"outcome":"platform_exhausted"}`, sin más.
create or replace function public.reserve_directory_email_quota(
  target_club_id uuid,
  sender_user_id uuid,
  send_request_id uuid,
  recipient_count integer,
  club_limit integer,
  platform_limit integer,
  window_start timestamptz
)
  returns jsonb
  language plpgsql
  volatile
  security definer
  set search_path = ''
as $$
declare
  club_used integer;
  platform_used integer;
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

  club_used := public.count_club_directory_emails_since(
    target_club_id, window_start);
  if recipient_count > club_limit - club_used then
    return jsonb_build_object(
      'outcome', 'exceeded',
      'remaining', greatest(club_limit - club_used, 0));
  end if;

  platform_used := public.count_directory_emails_since(window_start);
  if recipient_count > platform_limit - platform_used then
    return jsonb_build_object('outcome', 'platform_exhausted');
  end if;

  insert into public.directory_email_sends
    (club_id, sender_id, request_id, reserved_count)
  values (target_club_id, sender_user_id, send_request_id, recipient_count)
  returning id into new_send_id;

  return jsonb_build_object('outcome', 'reserved', 'send_id', new_send_id);
end;
$$;

-- Postgres concede `execute` a PUBLIC en toda función nueva, y el
-- `pg_default_acl` de Supabase además a `anon` y `authenticated`. Sólo el
-- servidor cuenta y reserva.
revoke all on function public.count_club_directory_emails_since(
  uuid, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.count_club_directory_emails_since(
  uuid, timestamptz)
  to service_role;

revoke all on function public.reserve_directory_email_quota(
  uuid, uuid, uuid, integer, integer, integer, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.reserve_directory_email_quota(
  uuid, uuid, uuid, integer, integer, integer, timestamptz)
  to service_role;

notify pgrst, 'reload schema';
