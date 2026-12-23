-- WG-Modus: geteilte Liste der Art „wg“ mit Putzplan (reihum, Punkte) und gemeinsamer Kasse.
-- Zugriff wie bei den geteilten Listen über public.ist_listen_mitglied (20261129_geteilte_listen.sql).

alter table public.shared_lists drop constraint shared_lists_kind_check;
alter table public.shared_lists add constraint shared_lists_kind_check check (kind in ('einkauf', 'packliste', 'liste', 'wg'));

create table public.shared_chores (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shared_lists on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  every_days integer not null default 7 check (every_days between 1 and 90),
  points integer not null default 1 check (points between 1 and 10),
  last_done date,
  last_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index shared_chores_list on public.shared_chores (list_id);

create table public.shared_chore_done (
  id uuid primary key default gen_random_uuid(),
  chore_id uuid not null references public.shared_chores on delete cascade,
  list_id uuid not null references public.shared_lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  done_on date not null default current_date,
  points integer not null default 1,
  created_at timestamptz not null default now()
);
create index shared_chore_done_list on public.shared_chore_done (list_id, done_on);

create table public.shared_expenses (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shared_lists on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  amount_cents integer not null check (amount_cents between 1 and 10000000),
  paid_by uuid not null references auth.users on delete cascade,
  split uuid[] not null check (cardinality(split) between 1 and 50),
  spent_on date not null default current_date,
  settle boolean not null default false,
  added_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index shared_expenses_list on public.shared_expenses (list_id);

alter table public.shared_chores enable row level security;
alter table public.shared_chore_done enable row level security;
alter table public.shared_expenses enable row level security;

create policy "Putzplan sehen" on public.shared_chores for select to authenticated using (public.ist_listen_mitglied(list_id));
create policy "Putzplan anlegen" on public.shared_chores for insert to authenticated with check (public.ist_listen_mitglied(list_id));
create policy "Putzplan ändern" on public.shared_chores for update to authenticated
  using (public.ist_listen_mitglied(list_id)) with check (public.ist_listen_mitglied(list_id));
create policy "Putzplan löschen" on public.shared_chores for delete to authenticated using (public.ist_listen_mitglied(list_id));

create policy "Erledigtes sehen" on public.shared_chore_done for select to authenticated using (public.ist_listen_mitglied(list_id));
create policy "Erledigt eintragen" on public.shared_chore_done for insert to authenticated
  with check (public.ist_listen_mitglied(list_id) and user_id = (select auth.uid()));
create policy "eigenes Erledigt zurücknehmen" on public.shared_chore_done for delete to authenticated
  using (public.ist_listen_mitglied(list_id) and user_id = (select auth.uid()));

create policy "Kasse sehen" on public.shared_expenses for select to authenticated using (public.ist_listen_mitglied(list_id));
create policy "Kasse eintragen" on public.shared_expenses for insert to authenticated with check (public.ist_listen_mitglied(list_id));
create policy "Kasse löschen" on public.shared_expenses for delete to authenticated using (public.ist_listen_mitglied(list_id));

-- Ändern nur, was die App ändert (last_done/last_by setzt nur der Trigger unten)
revoke update on public.shared_chores, public.shared_chore_done, public.shared_expenses from anon, authenticated;
grant update (title, every_days, points) on public.shared_chores to authenticated;

-- Erledigt: gehört zur Liste der Aufgabe, zählt deren Punkte, rückt „zuletzt gemacht“ weiter
create function public.wg_erledigt_stempeln() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  c public.shared_chores;
begin
  select * into c from public.shared_chores where id = new.chore_id;
  if c.id is null then
    raise exception 'Aufgabe gibt es nicht';
  end if;
  new.list_id := c.list_id;
  new.user_id := auth.uid();
  new.points := c.points;
  if new.done_on > current_date + 1 or new.done_on < current_date - 7 then
    new.done_on := current_date;
  end if;
  if c.last_done is null or new.done_on >= c.last_done then
    update public.shared_chores set last_done = new.done_on, last_by = new.user_id where id = c.id;
  end if;
  return new;
end;
$$;
create trigger wg_erledigt_stempeln before insert on public.shared_chore_done
  for each row execute function public.wg_erledigt_stempeln();

-- Zurücknehmen: „zuletzt gemacht“ wieder auf den letzten verbliebenen Eintrag
create function public.wg_erledigt_zuruecknehmen() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  last record;
begin
  select done_on, user_id into last from public.shared_chore_done
    where chore_id = old.chore_id order by done_on desc, created_at desc limit 1;
  update public.shared_chores set last_done = last.done_on, last_by = last.user_id where id = old.chore_id;
  return old;
end;
$$;
create trigger wg_erledigt_zuruecknehmen after delete on public.shared_chore_done
  for each row execute function public.wg_erledigt_zuruecknehmen();

-- Kasse: wer bezahlt hat und wer mitzahlt, müssen in der WG sein; wer eingetragen hat, setzt die Datenbank
create function public.wg_ausgabe_pruefen() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.added_by := auth.uid();
  if not exists (select 1 from public.shared_list_members m where m.list_id = new.list_id and m.user_id = new.paid_by) then
    raise exception 'Bezahlt von: nicht in der WG';
  end if;
  if exists (
    select 1 from unnest(new.split) p
    where not exists (select 1 from public.shared_list_members m where m.list_id = new.list_id and m.user_id = p)
  ) then
    raise exception 'Aufteilen: nicht alle in der WG';
  end if;
  return new;
end;
$$;
create trigger wg_ausgabe_pruefen before insert on public.shared_expenses
  for each row execute function public.wg_ausgabe_pruefen();

revoke execute on function public.wg_erledigt_stempeln() from public, anon, authenticated;
revoke execute on function public.wg_erledigt_zuruecknehmen() from public, anon, authenticated;
revoke execute on function public.wg_ausgabe_pruefen() from public, anon, authenticated;

alter publication supabase_realtime add table public.shared_chores, public.shared_chore_done, public.shared_expenses;
