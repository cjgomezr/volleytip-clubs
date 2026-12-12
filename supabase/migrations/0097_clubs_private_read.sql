-- La lista de clubes deja de ser pública (#19, RF-7 y D4 del PRD de V1). Con
-- un club daba igual que cualquiera leyera `clubs`, los textos de entrada y
-- las redes sin sesión. Con muchos en la misma base, eso es la lista de
-- clientes de la plataforma.
--
-- Las pantallas sin sesión (la entrada, el registro, la recuperación de
-- contraseña, el manifiesto) no dependen de estos permisos: la marca la lee el
-- servidor con la llave de servicio, en `src/lib/club/supabase-club-brand.ts`.
--
-- Producción reaplica el histórico entero en cada merge, así que `0001`,
-- `0022`, `0028` y `0091` vuelven a abrir la lectura y esta la vuelve a cerrar.

drop policy if exists clubs_select_anon on public.clubs;
drop policy if exists clubs_select_authenticated on public.clubs;
drop policy if exists club_sign_in_texts_select_public
  on public.club_sign_in_texts;
drop policy if exists club_social_links_select_public
  on public.club_social_links;

-- Un miembro lee las filas de su club, con la misma subconsulta que
-- `0025_club_positions.sql`: pasa por `members_select_own` (`0003`), así que
-- sólo encuentra su propia ficha.
drop policy if exists clubs_select_own_club on public.clubs;
create policy clubs_select_own_club
  on public.clubs
  for select
  to authenticated
  using (
    id in (
      select m.club_id from public.members m
       where m.user_id = (select auth.uid())
    )
  );

drop policy if exists club_sign_in_texts_select_own_club
  on public.club_sign_in_texts;
create policy club_sign_in_texts_select_own_club
  on public.club_sign_in_texts
  for select
  to authenticated
  using (
    club_id in (
      select m.club_id from public.members m
       where m.user_id = (select auth.uid())
    )
  );

drop policy if exists club_social_links_select_own_club
  on public.club_social_links;
create policy club_social_links_select_own_club
  on public.club_social_links
  for select
  to authenticated
  using (
    club_id in (
      select m.club_id from public.members m
       where m.user_id = (select auth.uid())
    )
  );

-- `anon` se queda sin nada. Quitar un privilegio de la tabla lo quita también
-- de cada columna, que es como `0022_club_brand.sql` concedió los de la marca;
-- se nombran igual para que se vea que esos cuatro son los que se van.
revoke all on public.clubs from anon;
revoke select (name, initials, accent_color, logo_path)
  on public.clubs from anon;
revoke all on public.club_sign_in_texts from anon;
revoke all on public.club_social_links from anon;
