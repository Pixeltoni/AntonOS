-- Geteilte Listen (Einkauf, Packliste, allgemein): eigene Tabellen mit Zugriff pro Liste,
-- nicht im persönlichen Datenblock user_data. Mitglied wird man nur über den Einladungscode.
-- Änderungen kommen per Supabase Realtime sofort bei allen an.

create table public.shared_lists (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  kind text not null default 'liste' check (kind in ('einkauf', 'packliste', 'liste')),
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table public.shared_list_members (
  list_id uuid not null references public.shared_lists on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  name text not null default '' check (char_length(name) <= 40),
  joined_at timestamptz not null default now(),
  primary key (list_id, user_id)
);
create index shared_list_members_user on public.shared_list_members (user_id);

create table public.shared_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shared_lists on delete cascade,
  text text not null check (char_length(text) between 1 and 200),
  amount text not null default '' check (char_length(amount) <= 40),
  section text not null default '' check (char_length(section) <= 40),
  done boolean not null default false,
  done_by uuid references auth.users on delete set null,
  done_at timestamptz,
  added_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shared_items_list on public.shared_items (list_id);

-- Mitgliedschaft prüfen (security definer, damit die Regeln sich nicht selbst abfragen)
create function public.ist_listen_mitglied(liste uuid) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.shared_list_members m where m.list_id = liste and m.user_id = (select auth.uid()))
$$;

alter table public.shared_lists enable row level security;
alter table public.shared_list_members enable row level security;
alter table public.shared_items enable row level security;

create policy "geteilte Listen sehen" on public.shared_lists for select to authenticated
  using (public.ist_listen_mitglied(id));
create policy "eigene Liste umbenennen" on public.shared_lists for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "eigene Liste löschen" on public.shared_lists for delete to authenticated
  using (owner = (select auth.uid()));

create policy "Mitglieder sehen" on public.shared_list_members for select to authenticated
  using (public.ist_listen_mitglied(list_id));
create policy "eigenen Namen ändern" on public.shared_list_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "austreten oder entfernen" on public.shared_list_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.shared_lists l where l.id = list_id and l.owner = (select auth.uid()))
  );

create policy "Einträge sehen" on public.shared_items for select to authenticated
  using (public.ist_listen_mitglied(list_id));
create policy "Einträge anlegen" on public.shared_items for insert to authenticated
  with check (public.ist_listen_mitglied(list_id));
create policy "Einträge ändern" on public.shared_items for update to authenticated
  using (public.ist_listen_mitglied(list_id)) with check (public.ist_listen_mitglied(list_id));
create policy "Einträge löschen" on public.shared_items for delete to authenticated
  using (public.ist_listen_mitglied(list_id));

-- Wer etwas abgehakt oder angelegt hat, setzt die Datenbank selbst (nicht der Client)
create function public.geteilten_eintrag_stempeln() returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.added_by := auth.uid();
    if new.done then
      new.done_by := auth.uid();
      new.done_at := now();
    else
      new.done_by := null;
      new.done_at := null;
    end if;
  else
    new.list_id := old.list_id;
    new.added_by := old.added_by;
    new.created_at := old.created_at;
    if new.done is distinct from old.done then
      if new.done then
        new.done_by := auth.uid();
        new.done_at := now();
      else
        new.done_by := null;
        new.done_at := null;
      end if;
    else
      new.done_by := old.done_by;
      new.done_at := old.done_at;
    end if;
  end if;
  return new;
end;
$$;

create trigger geteilten_eintrag_stempeln before insert or update on public.shared_items
  for each row execute function public.geteilten_eintrag_stempeln();

-- Einladungscode: 8 Zeichen ohne Verwechsler (kein 0/O, 1/I/L), 40 Bit Zufall
create function public.neuer_listen_code() returns text
language plpgsql volatile set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  bytes bytea;
  code text;
begin
  loop
    bytes := extensions.gen_random_bytes(8);
    code := '';
    for i in 0..7 loop
      code := code || substr(alphabet, 1 + (get_byte(bytes, i) % 31), 1);
    end loop;
    exit when not exists (select 1 from public.shared_lists where invite_code = code);
  end loop;
  return code;
end;
$$;

create function public.geteilte_liste_anlegen(titel text, art text, mein_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  neu uuid;
begin
  if auth.uid() is null then
    raise exception 'nicht angemeldet';
  end if;
  insert into public.shared_lists (owner, title, kind, invite_code)
    values (auth.uid(), left(trim(titel), 80), art, public.neuer_listen_code())
    returning id into neu;
  insert into public.shared_list_members (list_id, user_id, name)
    values (neu, auth.uid(), left(coalesce(trim(mein_name), ''), 40));
  return neu;
end;
$$;

create function public.geteilte_liste_beitreten(code text, mein_name text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  liste uuid;
begin
  if auth.uid() is null then
    raise exception 'nicht angemeldet';
  end if;
  select id into liste from public.shared_lists where invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'));
  if liste is null then
    raise exception 'Einladung ungültig';
  end if;
  insert into public.shared_list_members (list_id, user_id, name)
    values (liste, auth.uid(), left(coalesce(trim(mein_name), ''), 40))
    on conflict (list_id, user_id) do nothing;
  return liste;
end;
$$;

-- Vorschau für die Einladungsseite: Name der Liste, wer einlädt, wie viele dabei sind
create function public.geteilte_liste_vorschau(code text)
returns table (titel text, art text, von text, mitglieder integer)
language sql stable security definer set search_path = ''
as $$
  select l.title, l.kind,
    coalesce((select m.name from public.shared_list_members m where m.list_id = l.id and m.user_id = l.owner), ''),
    (select count(*)::integer from public.shared_list_members m where m.list_id = l.id)
  from public.shared_lists l
  where l.invite_code = upper(regexp_replace(code, '[^A-Za-z0-9]', '', 'g'))
$$;

-- Neuer Code (alter Link gilt dann nicht mehr), nur für die Besitzerin bzw. den Besitzer
create function public.geteilte_liste_neuer_code(liste uuid) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  code text := public.neuer_listen_code();
begin
  update public.shared_lists set invite_code = code where id = liste and owner = auth.uid();
  if not found then
    raise exception 'nur für die Besitzerin bzw. den Besitzer';
  end if;
  return code;
end;
$$;

revoke execute on function public.neuer_listen_code() from public, anon, authenticated;
revoke execute on function public.geteilte_liste_anlegen(text, text, text) from public, anon;
revoke execute on function public.geteilte_liste_beitreten(text, text) from public, anon;
revoke execute on function public.geteilte_liste_neuer_code(uuid) from public, anon;
revoke execute on function public.geteilte_liste_vorschau(text) from public;
grant execute on function public.geteilte_liste_anlegen(text, text, text) to authenticated;
grant execute on function public.geteilte_liste_beitreten(text, text) to authenticated;
grant execute on function public.geteilte_liste_neuer_code(uuid) to authenticated;
grant execute on function public.geteilte_liste_vorschau(text) to anon, authenticated;

-- Live-Abgleich
alter publication supabase_realtime add table public.shared_lists, public.shared_list_members, public.shared_items;

-- Nur angemeldete brauchen die Prüfung (Regeln gelten nur für authenticated)
revoke execute on function public.ist_listen_mitglied(uuid) from public, anon;
grant execute on function public.ist_listen_mitglied(uuid) to authenticated;

-- Ändern nur, was die App wirklich ändert: sonst könnte man z. B. die eigene Mitgliedschaft
-- per list_id in eine fremde Liste verschieben oder den Einladungscode frei wählen
revoke update on public.shared_lists, public.shared_list_members, public.shared_items from anon, authenticated;
grant update (title) on public.shared_lists to authenticated;
grant update (name) on public.shared_list_members to authenticated;
grant update (text, amount, section, done) on public.shared_items to authenticated;
