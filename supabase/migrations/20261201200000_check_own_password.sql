-- Eigenes Passwort ändern (Elternbereich → Konten): Der Server prüft vorher das alte Passwort.
-- Vergleich gegen den bcrypt-Hash in auth.users, ohne eine neue Sitzung zu erzeugen.
-- Nur service_role darf die Funktion aufrufen (Edge Function); Nutzer nie direkt.
create function public.check_own_password(p_user uuid, p_password text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select u.encrypted_password is not null and u.encrypted_password <> ''
            and u.encrypted_password = extensions.crypt(p_password, u.encrypted_password)
       from auth.users u where u.id = p_user),
    false)
$$;
revoke all on function public.check_own_password(uuid, text) from public, anon, authenticated;
grant execute on function public.check_own_password(uuid, text) to service_role;
