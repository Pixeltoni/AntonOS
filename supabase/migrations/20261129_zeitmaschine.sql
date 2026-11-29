-- Zeitmaschine: ein Stand je Tag (der letzte des Tages), 60 Tage im Ring-Speicher.
-- Geschrieben wird nur vom Trigger auf user_data, sobald an einem neuen Tag zum ersten Mal
-- gespeichert wird: Dann wandert der alte Stand (der letzte des vorigen Tages) hierher.
-- Der Platz `slot` wiederholt sich alle 60 Tage – so ersetzt ein neuer Tag den ältesten,
-- ohne dass je etwas gelöscht werden muss. Lesen darf jedes Konto nur seine eigenen Stände.

create table if not exists public.user_data_history (
  user_id uuid not null references auth.users (id) on delete cascade,
  slot smallint not null,
  day date not null,
  data jsonb not null,
  saved_at timestamptz not null default now(),
  primary key (user_id, slot)
);

alter table public.user_data_history enable row level security;

create policy "eigene Zeitmaschine lesen" on public.user_data_history
  for select using ((select auth.uid()) = user_id);

create or replace function public.user_data_tagesstand()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  alt date := (old.updated_at at time zone 'Europe/Berlin')::date;
  neu date := (now() at time zone 'Europe/Berlin')::date;
begin
  if alt < neu then
    insert into public.user_data_history (user_id, slot, day, data, saved_at)
    values (old.user_id, ((alt - date '2000-01-01') % 60)::smallint, alt, old.data, now())
    on conflict (user_id, slot) do update
      set day = excluded.day, data = excluded.data, saved_at = excluded.saved_at;
  end if;
  return null;
end;
$$;

create trigger user_data_tagesstand
  after update on public.user_data
  for each row execute function public.user_data_tagesstand();


-- Trigger-Funktion, nicht zum direkten Aufruf
revoke execute on function public.user_data_tagesstand() from public, anon, authenticated;
