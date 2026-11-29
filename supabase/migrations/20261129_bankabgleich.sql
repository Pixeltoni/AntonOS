-- Konto automatisch (Enable Banking): Verbindungen zur Bank je Konto.
-- session_id ist der Zugang zu den Umsätzen – nur die Funktion „bank“ (service_role) liest und
-- schreibt die Tabelle, die App sieht sie nie (keine Regeln für angemeldete Konten).
create table public.bank_verbindungen (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  bank text not null,
  session_id text not null,
  gueltig_bis timestamptz,
  konten jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index bank_verbindungen_user on public.bank_verbindungen (user_id);
alter table public.bank_verbindungen enable row level security;
revoke all on public.bank_verbindungen from anon, authenticated;
