-- SundayKit Multi-Church Bulletin Hub — Supabase Postgres Schema
-- Follows Supabase security & Postgres best practices:
-- 1. All public tables have Row-Level Security (RLS) enabled.
-- 2. Admin PINs live in a non-exposed `private` schema (never readable by anon/client).
-- 3. Server-side 4-upload Free Trial limit is enforced in Edge Functions.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- 1. Publicly readable church bulletins (sanitized JSON, never includes adminPin)
create table if not exists public.church_bulletins (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9_-]{1,60}$'),
  plan text not null default 'free' check (plan in ('free', 'basic', 'all_in_one')),
  ai_uploads_used integer not null default 0 check (ai_uploads_used >= 0),
  free_upload_limit integer not null default 4 check (free_upload_limit >= 0),
  bulletin_json jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.church_bulletins enable row level security;

-- Congregation members can read any church's published bulletin
drop policy if exists "Public read church bulletins" on public.church_bulletins;
create policy "Public read church bulletins"
  on public.church_bulletins
  for select
  to anon, authenticated
  using (true);

-- Explicit grant for Data API read only (mutations go through PIN-verified Edge Functions)
grant select on public.church_bulletins to anon, authenticated;
grant all on public.church_bulletins to service_role;

-- 2. Private admin credentials (never exposed over PostgREST Data API)
create table if not exists private.church_admin_secrets (
  church_slug text primary key references public.church_bulletins(slug) on delete cascade,
  admin_pin text not null default '1234',
  updated_at timestamptz not null default now()
);

alter table private.church_admin_secrets enable row level security;
revoke all on private.church_admin_secrets from public, anon, authenticated;
grant usage on schema private to service_role;
grant all on private.church_admin_secrets to service_role;

-- 3. Real-time NFC / 1-Tap attendance check-ins (no direct anon SELECT so member names stay private)
create table if not exists public.church_attendance (
  id uuid primary key default gen_random_uuid(),
  church_slug text not null references public.church_bulletins(slug) on delete cascade,
  service_date text not null,
  device_id text not null,
  attendee_name text not null default 'Anonymous Tap',
  is_named boolean not null default false,
  party_count integer not null default 1 check (party_count between 1 and 20),
  source text not null default 'NFC Auto-Tap',
  checked_in_at timestamptz not null default now(),
  unique (church_slug, service_date, device_id)
);

create index if not exists idx_church_attendance_lookup
  on public.church_attendance (church_slug, service_date, checked_in_at desc);

alter table public.church_attendance enable row level security;
revoke all on public.church_attendance from public, anon, authenticated;
grant all on public.church_attendance to service_role;

-- 4. AI Upload audit log (tracks each PDF/Word conversion per church)
create table if not exists private.ai_upload_logs (
  id uuid primary key default gen_random_uuid(),
  church_slug text not null references public.church_bulletins(slug) on delete cascade,
  file_name text not null,
  file_type text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_upload_logs_church
  on private.ai_upload_logs (church_slug, created_at desc);

alter table private.ai_upload_logs enable row level security;
revoke all on private.ai_upload_logs from public, anon, authenticated;
grant all on private.ai_upload_logs to service_role;

-- Helper: Seed initial churches (optional — Edge Functions also auto-seed on first publish)
-- Example:
-- insert into public.church_bulletins (slug, plan, bulletin_json) values ('beth-eden', 'free', '{}'::jsonb) on conflict do nothing;
-- insert into private.church_admin_secrets (church_slug, admin_pin) values ('beth-eden', '1234') on conflict do nothing;
