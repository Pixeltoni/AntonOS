-- Erinnerungen per Push: Das iPhone meldet seine Push-Kennung und welche Erinnerungen es selbst
-- geplant hat. pg_cron ruft jede Minute die Supabase-Funktion `erinnerungen` auf, die alles Fällige,
-- das kein Gerät selbst geplant hat, über Apple (APNs) schickt. Logik in src/lib/pushreminders.ts.

create table if not exists public.push_geraete (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  zeitzone text not null default 'Europe/Berlin',
  -- Erinnerungen, die das Gerät selbst beim System angemeldet hat (`tag|at`, lib/pushreminders.ts)
  geplant text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create index if not exists push_geraete_user on public.push_geraete (user_id);
alter table public.push_geraete enable row level security;
-- lesen und abmelden nur die eigenen Geräte; eintragen nur per push_geraet_melden
create policy "eigene Geräte lesen" on public.push_geraete for select to authenticated using (user_id = (select auth.uid()));
create policy "eigene Geräte abmelden" on public.push_geraete for delete to authenticated using (user_id = (select auth.uid()));

-- Was schon geschickt wurde (nie doppelt); nur die Funktion liest und schreibt
create table if not exists public.push_gesendet (
  user_id uuid not null references auth.users (id) on delete cascade,
  schluessel text not null,
  gesendet_am timestamptz not null default now(),
  primary key (user_id, schluessel)
);
alter table public.push_gesendet enable row level security;

-- Gerät anmelden bzw. auffrischen; nimmt die Kennung auch einem anderen Konto ab (neu angemeldet)
create or replace function public.push_geraet_melden(p_token text, p_zeitzone text, p_geplant text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'nicht angemeldet'; end if;
  if p_token !~ '^[0-9a-f]{32,200}$' then raise exception 'ungültige Kennung'; end if;
  insert into public.push_geraete (token, user_id, zeitzone, geplant, updated_at)
  values (p_token, (select auth.uid()), coalesce(nullif(p_zeitzone, ''), 'Europe/Berlin'), coalesce(p_geplant[1:200], '{}'), now())
  on conflict (token) do update
    set user_id = excluded.user_id, zeitzone = excluded.zeitzone, geplant = excluded.geplant, updated_at = now();
end;
$$;
revoke execute on function public.push_geraet_melden(text, text, text[]) from public, anon;
grant execute on function public.push_geraet_melden(text, text, text[]) to authenticated;

-- Jede Minute die Funktion anstoßen; das gemeinsame Geheimnis liegt im Vault (`erinnerungen_takt`),
-- die Funktion prüft es per erinnerungen_takt_pruefen (nur service_role).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'erinnerungen_takt', 'Takt für die Funktion erinnerungen')
where not exists (select 1 from vault.secrets where name = 'erinnerungen_takt');

create or replace function public.erinnerungen_takt_pruefen(p_takt text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'erinnerungen_takt' and decrypted_secret = p_takt);
$$;
revoke execute on function public.erinnerungen_takt_pruefen(text) from public, anon, authenticated;
grant execute on function public.erinnerungen_takt_pruefen(text) to service_role;

create or replace function public.erinnerungen_tick()
returns void
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := 'https://nvbavfkkzipphcxoujhz.supabase.co/functions/v1/erinnerungen',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-takt',
      (select decrypted_secret from vault.decrypted_secrets where name = 'erinnerungen_takt')),
    timeout_milliseconds := 20000
  )
  where exists (select 1 from public.push_geraete);
$$;
revoke execute on function public.erinnerungen_tick() from public, anon, authenticated;

select cron.schedule('erinnerungen', '* * * * *', 'select public.erinnerungen_tick()');
