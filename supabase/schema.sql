-- ============================================================================
-- Mobile-Browser Pay-to-Play PC Game Rental System — Supabase Schema
-- Run this entire script in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

-- Enable UUID generation (usually already enabled on Supabase)
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

-- Rental time packages priced in NPR (Rs)
create table if not exists public.packages (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  duration_minutes int not null check (duration_minutes between 5 and 1440),
  price_npr int not null check (price_npr >= 0 and price_npr <= 100000),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Customer booking & active play sessions
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  player_name text not null check (char_length(trim(player_name)) between 1 and 100),
  player_phone text not null check (char_length(trim(player_phone)) between 7 and 30),
  package_id uuid not null references public.packages(id) on delete restrict,
  duration_minutes int not null check (duration_minutes between 5 and 2880),
  amount_npr int not null check (amount_npr >= 0),
  transaction_id text not null check (char_length(trim(transaction_id)) between 2 and 120),
  screenshot_url text null,
  status text not null default 'pending'
    check (status in ('pending', 'active', 'rejected', 'completed', 'force_stopped')),
  session_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  started_at timestamptz null,
  end_time timestamptz null
);

-- Single-row global system configuration & PC heartbeat
create table if not exists public.system_config (
  id int primary key default 1 check (id = 1),
  stream_url text not null default '',
  qr_image_url text not null default '',
  pc_status text not null default 'offline'
    check (pc_status in ('available', 'in_use', 'offline')),
  last_heartbeat_at timestamptz null
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES & CONSTRAINTS
-- ----------------------------------------------------------------------------

-- Guarantee at most ONE active session at the database level (race-safe)
create unique index if not exists idx_sessions_single_active
  on public.sessions ((true))
  where status = 'active';

create index if not exists idx_sessions_status_created
  on public.sessions (status, created_at desc);

create index if not exists idx_sessions_created_at
  on public.sessions (created_at desc);

create index if not exists idx_packages_active_sort
  on public.packages (is_active, sort_order asc);

-- ----------------------------------------------------------------------------
-- 3. SEED DATA (Idempotent)
-- ----------------------------------------------------------------------------

-- Default single-row system_config
insert into public.system_config (id, stream_url, qr_image_url, pc_status, last_heartbeat_at)
values (1, '', '/qr.jpg', 'offline', null)
on conflict (id) do update
set qr_image_url = case
  when coalesce(trim(public.system_config.qr_image_url), '') = '' then '/qr.jpg'
  else public.system_config.qr_image_url
end;

-- Seed 3 default NPR packages only if table is currently empty
insert into public.packages (name, duration_minutes, price_npr, is_active, sort_order)
select v.name, v.duration_minutes, v.price_npr, true, v.sort_order
from (
  values
    ('30 Mins', 30, 50, 1),
    ('1 Hour', 60, 90, 2),
    ('2 Hours', 120, 160, 3)
) as v(name, duration_minutes, price_npr, sort_order)
where not exists (select 1 from public.packages);

-- ----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
-- Security Model:
--   - Public (anon / authenticated):
--       * Can READ only active rows in `packages`.
--       * Can INSERT only `pending` rows in `sessions` (no started_at/end_time).
--       * Cannot READ/UPDATE/DELETE `sessions`.
--       * Cannot READ/UPDATE/DELETE `system_config`.
--   - Next.js Server API Routes use SUPABASE_SERVICE_ROLE_KEY which bypasses RLS.
--     Therefore `stream_url`, customer phone numbers, and screenshots are NEVER
--     exposed directly to browser Supabase clients.

alter table public.packages enable row level security;
alter table public.sessions enable row level security;
alter table public.system_config enable row level security;

-- Clean existing policies so script is safe to re-run
drop policy if exists "Public can view active packages" on public.packages;
drop policy if exists "Public can create pending sessions" on public.sessions;

-- packages: public SELECT for active packages only
create policy "Public can view active packages"
  on public.packages
  for select
  to anon, authenticated
  using (is_active = true);

-- sessions: public INSERT restricted strictly to pending bookings
create policy "Public can create pending sessions"
  on public.sessions
  for insert
  to anon, authenticated
  with check (
    status = 'pending'
    and started_at is null
    and end_time is null
  );

-- Explicit table grants (defense in depth)
revoke all on public.system_config from anon, authenticated;
revoke select, update, delete on public.sessions from anon, authenticated;
grant select on public.packages to anon, authenticated;
grant insert on public.sessions to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. SUPABASE STORAGE BUCKET: payment-screenshots
-- ----------------------------------------------------------------------------
-- Creates a PRIVATE bucket for uploaded eSewa/Fonepay payment screenshots.
-- Uploads and short-lived signed view URLs are handled server-side by Next.js
-- Route Handlers using the SUPABASE_SERVICE_ROLE_KEY.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'payment-screenshots',
  'payment-screenshots',
  false,
  5242880, -- 5 MB max
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- No public storage policies are created intentionally so only the
-- server-side Service Role key can upload/sign payment proof screenshots.

-- Optional Manual Step (if SQL bucket creation is restricted in your project):
--   1. Go to Supabase Dashboard -> Storage -> New Bucket
--   2. Name: payment-screenshots
--   3. Toggle "Public bucket" OFF (Private)
--   4. Set File size limit to 5 MB and allowed MIME types to image/png, image/jpeg, image/webp

-- ----------------------------------------------------------------------------
-- 6. REALTIME PUBLICATION (Optional)
-- ----------------------------------------------------------------------------
-- Because RLS blocks anonymous reads on `sessions` and `system_config`, the
-- customer UI safely polls GET /api/sessions/[token] every 3 seconds (so
-- `stream_url` is strictly gated on the server). Enabling Realtime below is
-- safe and available for any future service-role / authenticated listeners.
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'sessions'
  ) then
    alter publication supabase_realtime add table public.sessions;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'system_config'
  ) then
    alter publication supabase_realtime add table public.system_config;
  end if;
end $$;
