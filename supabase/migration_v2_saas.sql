-- ============================================================================
-- CloudRig.np v2 SaaS Migration
-- Adds: Google OAuth & Email Users, Gaming PCs, Advance Bookings (with DB
-- overlap exclusion constraint), Live Gaming Sessions, Queue System,
-- Maintenance Blocks, Notifications, and Booking Settings.
--
-- SAFE & IDEMPOTENT: Preserves existing packages, sessions, and system_config!
-- Run in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

-- ----------------------------------------------------------------------------
-- 1. USERS (Customers & Admins — Email/Password + Google OAuth 2.0)
-- ----------------------------------------------------------------------------
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 1 and 100),
  display_name text not null default '',
  email text not null,
  phone text null,
  password_hash text null,
  avatar_url text null,
  google_user_id text null unique,
  role text not null default 'customer' check (role in ('customer', 'admin')),
  show_activity_publicly boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Enforce case-insensitive unique emails (prevents duplicate accounts)
create unique index if not exists idx_users_email_lower
  on public.users (lower(email));

create index if not exists idx_users_google_id
  on public.users (google_user_id)
  where google_user_id is not null;

-- Password reset tokens (hashed with SHA-256, never stored plaintext)
create table if not exists public.password_resets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_password_resets_user
  on public.password_resets (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 2. GAMING PCS
-- ----------------------------------------------------------------------------
create table if not exists public.gaming_pcs (
  id uuid primary key default gen_random_uuid(),
  pc_name text not null unique check (char_length(trim(pc_name)) between 1 and 60),
  specifications jsonb not null default '{}'::jsonb,
  status text not null default 'offline'
    check (status in ('available', 'playing', 'reserved', 'offline', 'maintenance')),
  supported_games text[] not null default array[]::text[],
  stream_url text not null default '',
  is_active boolean not null default true,
  last_heartbeat_at timestamptz null,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Seed ONLY the 1 real host rig (Rig-01) synced from system_config — NO fake PCs
insert into public.gaming_pcs (
  pc_name,
  specifications,
  status,
  supported_games,
  stream_url,
  is_active,
  last_heartbeat_at,
  sort_order
)
select
  'Rig-01',
  jsonb_build_object(
    'cpu', 'Host Gaming CPU',
    'gpu', 'Dedicated Gaming GPU',
    'ram', '16 GB+ DDR4',
    'display', '1080p 60fps WebRTC',
    'os', 'Windows 11'
  ),
  case
    when sc.pc_status = 'available' then 'available'
    when sc.pc_status = 'in_use' then 'playing'
    else 'offline'
  end,
  array['VODKA Game'],
  coalesce(sc.stream_url, ''),
  true,
  sc.last_heartbeat_at,
  1
from public.system_config sc
where sc.id = 1
  and not exists (select 1 from public.gaming_pcs);

-- ----------------------------------------------------------------------------
-- 3. BOOKING SETTINGS (Single-row configuration)
-- ----------------------------------------------------------------------------
create table if not exists public.booking_settings (
  id int primary key default 1 check (id = 1),
  open_hour int not null default 9 check (open_hour between 0 and 23),
  close_hour int not null default 23 check (close_hour between 1 and 24 and close_hour > open_hour),
  slot_interval_minutes int not null default 30 check (slot_interval_minutes in (15, 30, 60)),
  pending_expiry_minutes int not null default 30 check (pending_expiry_minutes between 5 and 240),
  cancellation_cutoff_minutes int not null default 60 check (cancellation_cutoff_minutes between 0 and 1440),
  hourly_rate_npr int not null default 90 check (hourly_rate_npr >= 0),
  timezone text not null default 'Asia/Kathmandu'
);

insert into public.booking_settings (id)
values (1)
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 4. BOOKINGS (Advance Pre-Booking with Double-Booking Prevention)
-- ----------------------------------------------------------------------------
create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  pc_id uuid not null references public.gaming_pcs(id) on delete restrict,
  booking_date date not null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  duration_minutes int not null check (duration_minutes between 15 and 720),
  game_name text not null default 'VODKA Game',
  package_name text null,
  total_amount int not null check (total_amount >= 0),
  payment_method text not null default 'esewa'
    check (payment_method in ('esewa', 'fonepay', 'khalti')),
  transaction_id text null,
  screenshot_url text null,
  payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid', 'pending_verification', 'paid', 'refunded', 'failed')),
  booking_status text not null default 'pending'
    check (booking_status in ('pending', 'confirmed', 'active', 'cancelled', 'completed', 'rejected', 'expired')),
  booking_reference text not null unique,
  notes text null,
  expires_at timestamptz null,
  reminded_15m_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);

-- DB-level exclusion constraint: ONE PC cannot have overlapping active/confirmed/pending bookings
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'bookings_no_overlap'
  ) then
    alter table public.bookings
      add constraint bookings_no_overlap
      exclude using gist (
        pc_id with =,
        tstzrange(start_time, end_time, '[)') with &&
      )
      where (booking_status in ('pending', 'confirmed', 'active'));
  end if;
end $$;

create index if not exists idx_bookings_user_created
  on public.bookings (user_id, created_at desc);

create index if not exists idx_bookings_pc_time
  on public.bookings (pc_id, start_time asc);

create index if not exists idx_bookings_status_start
  on public.bookings (booking_status, start_time asc);

create index if not exists idx_bookings_date
  on public.bookings (booking_date);

-- ----------------------------------------------------------------------------
-- 5. MAINTENANCE BLOCKS (Admin can block PC time slots)
-- ----------------------------------------------------------------------------
create table if not exists public.maintenance_blocks (
  id uuid primary key default gen_random_uuid(),
  pc_id uuid not null references public.gaming_pcs(id) on delete cascade,
  start_time timestamptz not null,
  end_time timestamptz not null,
  reason text not null default 'Scheduled Maintenance',
  created_by uuid null references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_time > start_time)
);

create index if not exists idx_maintenance_pc_time
  on public.maintenance_blocks (pc_id, start_time asc);

-- ----------------------------------------------------------------------------
-- 6. GAMING SESSIONS (Live Playing State per PC)
-- ----------------------------------------------------------------------------
create table if not exists public.gaming_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references public.users(id) on delete set null,
  pc_id uuid not null references public.gaming_pcs(id) on delete restrict,
  booking_id uuid null references public.bookings(id) on delete set null,
  game_name text not null default 'VODKA Game',
  session_start timestamptz not null default now(),
  session_end timestamptz not null,
  session_status text not null default 'active'
    check (session_status in ('active', 'completed', 'force_stopped')),
  session_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  check (session_end > session_start)
);

-- At most ONE active session per gaming PC
create unique index if not exists idx_gaming_sessions_one_active_per_pc
  on public.gaming_sessions (pc_id)
  where session_status = 'active';

create index if not exists idx_gaming_sessions_status_end
  on public.gaming_sessions (session_status, session_end asc);

create index if not exists idx_gaming_sessions_user
  on public.gaming_sessions (user_id, created_at desc);

-- ----------------------------------------------------------------------------
-- 7. BOOKING QUEUE (Waitlist when all PCs are busy)
-- ----------------------------------------------------------------------------
create table if not exists public.booking_queue (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  preferred_pc_id uuid null references public.gaming_pcs(id) on delete set null,
  duration_minutes int not null default 60 check (duration_minutes between 15 and 480),
  game_name text not null default 'VODKA Game',
  status text not null default 'waiting'
    check (status in ('waiting', 'notified', 'assigned', 'cancelled', 'expired')),
  assigned_pc_id uuid null references public.gaming_pcs(id) on delete set null,
  assigned_booking_id uuid null references public.bookings(id) on delete set null,
  notified_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_queue_status_created
  on public.booking_queue (status, created_at asc);

-- Prevent a user from joining the waiting queue twice simultaneously
create unique index if not exists idx_queue_one_active_per_user
  on public.booking_queue (user_id)
  where status in ('waiting', 'notified');

-- ----------------------------------------------------------------------------
-- 8. NOTIFICATIONS (In-app notifications per user)
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'info',
  link text null,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, is_read, created_at desc);

-- ----------------------------------------------------------------------------
-- 9. ROW LEVEL SECURITY (Defense in depth — server API routes use SERVICE_ROLE_KEY)
-- ----------------------------------------------------------------------------
alter table public.users enable row level security;
alter table public.password_resets enable row level security;
alter table public.gaming_pcs enable row level security;
alter table public.booking_settings enable row level security;
alter table public.bookings enable row level security;
alter table public.maintenance_blocks enable row level security;
alter table public.gaming_sessions enable row level security;
alter table public.booking_queue enable row level security;
alter table public.notifications enable row level security;

revoke all on public.users from anon, authenticated;
revoke all on public.password_resets from anon, authenticated;
revoke all on public.bookings from anon, authenticated;
revoke all on public.maintenance_blocks from anon, authenticated;
revoke all on public.gaming_sessions from anon, authenticated;
revoke all on public.booking_queue from anon, authenticated;
revoke all on public.notifications from anon, authenticated;
revoke all on public.booking_settings from anon, authenticated;

-- gaming_pcs: allow read of safe non-sensitive PC columns only through server API
-- (keeping stream_url private — never grant direct select on gaming_pcs to anon)
revoke all on public.gaming_pcs from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'gaming_pcs',
    'bookings',
    'gaming_sessions',
    'booking_queue',
    'notifications'
  ]
  loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;
