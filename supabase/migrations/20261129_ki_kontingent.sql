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

-- Nur noch die Funktion „lernkarten“ (service_role) zählt, mit fester Grenze pro Konto.
-- Vorher konnte man die RPC selbst aufrufen und mit eigenen Grenzen das gemeinsame Tageskontingent füllen.

create function public.ki_kontingent(nutzer uuid, grenze integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  heute date := (now() at time zone 'Europe/Berlin')::date;
  bisher integer;
begin
  if nutzer is null then
    return false;
  end if;
  select anzahl into bisher from public.ki_nutzung where user_id = nutzer and tag = heute;
  if coalesce(bisher, 0) >= grenze then
    return false;
  end if;
  if (select coalesce(sum(anzahl), 0) from public.ki_nutzung where tag = heute) >= 100 then
    return false;
  end if;
  insert into public.ki_nutzung (user_id, tag, anzahl) values (nutzer, heute, 1)
    on conflict (user_id, tag) do update set anzahl = public.ki_nutzung.anzahl + 1;
  return true;
end;
$$;

revoke execute on function public.ki_kontingent(uuid, integer) from public, anon, authenticated;
grant execute on function public.ki_kontingent(uuid, integer) to service_role;

-- Die alte Fassung mit nur einer Grenze sagt immer nein und ist für niemanden mehr aufrufbar
create or replace function public.ki_kontingent(grenze integer) returns boolean
language sql stable set search_path = ''
as $$ select false $$;

revoke execute on function public.ki_kontingent(integer) from public, anon, authenticated, service_role;
