-- Tageskontingent für KI-Funktionen (z. B. Lernkarten aus Folien): schützt den API-Schlüssel
-- davor, dass jemand mit einem beliebigen Konto beliebig viele Anfragen schickt.
create table public.ki_nutzung (
  user_id uuid not null references auth.users on delete cascade,
  tag date not null,
  anzahl integer not null default 0,
  primary key (user_id, tag)
);
alter table public.ki_nutzung enable row level security;
-- Keine Regeln: nur die Funktion unten (security definer) liest und schreibt.

-- Zählt eine Anfrage des angemeldeten Kontos für heute und sagt, ob sie noch ins Kontingent passt.
-- Zusätzlich gilt eine Grenze für alle Konten zusammen (100 Anfragen am Tag), falls sich jemand
-- viele Konten anlegt.
create function public.ki_kontingent(grenze integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
  heute date := (now() at time zone 'Europe/Berlin')::date;
begin
  if auth.uid() is null then
    return false;
  end if;
  if (select coalesce(sum(anzahl), 0) from public.ki_nutzung where tag = heute) >= 100 then
    return false;
  end if;
  insert into public.ki_nutzung (user_id, tag, anzahl) values (auth.uid(), heute, 1)
    on conflict (user_id, tag) do update set anzahl = public.ki_nutzung.anzahl + 1
    returning anzahl into n;
  return n <= grenze;
end;
$$;

revoke execute on function public.ki_kontingent(integer) from public, anon;
grant execute on function public.ki_kontingent(integer) to authenticated;
