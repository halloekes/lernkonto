-- Spitzname für die Begrüßung in der Kinder-Ansicht (z. B. „Kiki“ für Kim).
-- Eltern setzen ihn im Elternbereich; die bestehende Policy profiles_update_children erlaubt
-- Updates nur Eltern derselben Familie auf Kinderprofile. Kinder können ihn nicht selbst ändern.
alter table public.profiles
  add column nickname text null check (nickname is null or length(nickname) between 1 and 30);

grant update (nickname) on public.profiles to authenticated;
