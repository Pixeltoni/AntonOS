-- Lichtwecker: Die App legt einen Plan mit Govee-Befehlen ab (src/lib/sunrise.ts, components/sunrise.tsx),
-- pg_cron schickt jede Minute die fälligen Befehle über pg_net an Govee – auch wenn das iPhone gesperrt ist.
-- Der Plan steht als JSON-Liste in licht_konto.plan; gesendet_bis merkt sich, bis wann schon verschickt wurde.
-- (Die Tabelle licht_plan stammt aus einem ersten Entwurf und wird nicht benutzt.)

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.licht_konto (
  user_id uuid primary key references auth.users (id) on delete cascade,
  govee_key text not null check (char_length(govee_key) between 16 and 80),
  updated_at timestamptz not null default now()
);
alter table public.licht_konto enable row level security;
create policy "eigenes Konto" on public.licht_konto for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create table if not exists public.licht_plan (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  run_at timestamptz not null,
  body jsonb not null check (pg_column_size(body) < 2000)
);
create index if not exists licht_plan_run_at on public.licht_plan (run_at);
create index if not exists licht_plan_user on public.licht_plan (user_id);
alter table public.licht_plan enable row level security;
create policy "eigener Plan" on public.licht_plan for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

alter table public.licht_konto add column if not exists plan jsonb not null default '[]'::jsonb;
alter table public.licht_konto add column if not exists gesendet_bis timestamptz not null default now();

-- Ersetzt den ganzen Plan (leer = Lichtwecker aus; dann wird auch der Govee-Schlüssel überschrieben)
create or replace function public.licht_plan_setzen(schluessel text, schritte jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  gefiltert jsonb;
begin
  if uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  if jsonb_typeof(schritte) <> 'array' or jsonb_array_length(schritte) > 8000 then
    raise exception 'Plan ungültig';
  end if;
  select coalesce(jsonb_agg(s order by (s ->> 'at')::timestamptz), '[]'::jsonb) into gefiltert
  from jsonb_array_elements(schritte) as s
  where jsonb_typeof(s -> 'body') = 'object'
    and (s ->> 'at')::timestamptz between now() and now() + interval '31 days';
  if schluessel is null then
    gefiltert := '[]'::jsonb;
  end if;
  insert into public.licht_konto (user_id, govee_key, plan, gesendet_bis, updated_at)
  values (uid, coalesce(schluessel, 'aus-aus-aus-aus-aus'), gefiltert, now(), now())
  on conflict (user_id) do update
    set govee_key = excluded.govee_key, plan = excluded.plan, gesendet_bis = excluded.gesendet_bis, updated_at = excluded.updated_at;
  return jsonb_array_length(gefiltert);
end;
$$;
revoke execute on function public.licht_plan_setzen(text, jsonb) from public, anon;
grant execute on function public.licht_plan_setzen(text, jsonb) to authenticated;

-- Jede Minute: fällige Befehle an Govee schicken (höchstens 3 Minuten verspätet, ältere verfallen)
create or replace function public.licht_tick()
returns integer
language sql
security definer
set search_path = ''
as $$
  with jetzt as (
    select now() as t
  ), faellig as (
    select k.govee_key, s.value as schritt, (s.value ->> 'at')::timestamptz as at
    from public.licht_konto as k
    cross join jetzt
    cross join lateral jsonb_array_elements(k.plan) as s (value)
    where jsonb_array_length(k.plan) > 0
      and (s.value ->> 'at')::timestamptz > greatest(k.gesendet_bis, jetzt.t - interval '3 minutes')
      and (s.value ->> 'at')::timestamptz <= jetzt.t
  ), gesendet as (
    select net.http_post(
      url := 'https://openapi.api.govee.com/router/api/v1/device/control',
      body := jsonb_build_object('requestId', gen_random_uuid()::text, 'payload', f.schritt -> 'body'),
      headers := jsonb_build_object('Govee-API-Key', f.govee_key, 'Content-Type', 'application/json'),
      timeout_milliseconds := 10000
    ) as request_id
    from (select * from faellig order by at) as f
  ), markiert as (
    update public.licht_konto
    set gesendet_bis = (select t from jetzt)
    where jsonb_array_length(plan) > 0
    returning 1
  )
  select (select count(*)::integer from gesendet) + 0 * (select count(*)::integer from markiert);
$$;
revoke execute on function public.licht_tick() from public, anon, authenticated;

select cron.schedule('lichtwecker', '* * * * *', 'select public.licht_tick()');
