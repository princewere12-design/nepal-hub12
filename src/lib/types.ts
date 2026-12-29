export type SessionStatus =
  | "pending"
  | "active"
  | "rejected"
  | "completed"
  | "force_stopped";

export type PcStatus = "available" | "in_use" | "offline";

export interface PackageRow {
  id: string;
  name: string;
  duration_minutes: number;
  price_npr: number;
  is_active: boolean;
  sort_order: number;
  created_at?: string;
}

export interface SessionRow {
  id: string;
  player_name: string;
  player_phone: string;
  package_id: string;
  duration_minutes: number;
  amount_npr: number;
  transaction_id: string;
  screenshot_url: string | null;
  status: SessionStatus;
  session_token: string;
  created_at: string;
  started_at: string | null;
  end_time: string | null;
}

export interface AdminSessionView extends SessionRow {
  package_name: string | null;
  screenshot_signed_url: string | null;
  remaining_seconds: number;
}

export interface SystemConfigRow {
  id: number;
  stream_url: string;
  qr_image_url: string;
  pc_status: PcStatus;
  last_heartbeat_at: string | null;
}

export interface PublicStatusResponse {
  pc_status: PcStatus;
  is_online: boolean;
  remaining_seconds: number;
  end_time: string | null;
  qr_image_url: string;
  packages: PackageRow[];
  server_time: string;
}

export interface PublicSessionResponse {
  id: string;
  session_token: string;
  player_name: string;
  package_name: string | null;
  duration_minutes: number;
  amount_npr: number;
  transaction_id: string;
  status: SessionStatus;
  created_at: string;
  started_at: string | null;
  end_time: string | null;
  remaining_seconds: number;
  stream_url: string | null;
  server_time: string;
}

export interface AdminDashboardResponse {
  config: SystemConfigRow;
  computed_pc_status: PcStatus;
  is_online: boolean;
  heartbeat_age_seconds: number | null;
  active_session: AdminSessionView | null;
  pending_sessions: AdminSessionView[];
  recent_sessions: AdminSessionView[];
  packages: PackageRow[];
  stats: {
    pending_count: number;
    today_revenue_npr: number;
    completed_today_count: number;
  };
  server_time: string;
}

export interface AgentStateResponse {
  status: "idle" | "active" | "completed" | "force_stopped";
  session_id: string | null;
  end_time: string | null;
  remaining_seconds: number;
  should_kill: boolean;
  server_time: string;
}

// ============================================================================
// v2 SaaS Types — Users, Google OAuth, PCs, Advance Bookings, Queue, Alerts
// ============================================================================

export type UserRole = "customer" | "admin";

export interface UserRow {
  id: string;
  full_name: string;
  display_name: string;
  email: string;
  phone: string | null;
  password_hash?: string | null;
  avatar_url: string | null;
  google_user_id: string | null;
  role: UserRole;
  show_activity_publicly: boolean;
  created_at: string;
  updated_at?: string;
}

export interface SafeUser {
  id: string;
  full_name: string;
  display_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  google_linked: boolean;
  role: UserRole;
  show_activity_publicly: boolean;
  created_at: string;
}

export type GamingPcStatus =
  | "available"
  | "playing"
  | "reserved"
  | "offline"
  | "maintenance";

export interface GamingPcSpecs {
  cpu?: string;
  gpu?: string;
  ram?: string;
  storage?: string;
  display?: string;
  os?: string;
  [key: string]: string | undefined;
}

export interface GamingPcRow {
  id: string;
  pc_name: string;
  specifications: GamingPcSpecs;
  status: GamingPcStatus;
  supported_games: string[];
  stream_url?: string;
  is_active: boolean;
  last_heartbeat_at: string | null;
  sort_order: number;
  created_at?: string;
}

export interface PublicGamingPc {
  id: string;
  pc_name: string;
  specifications: GamingPcSpecs;
  status: GamingPcStatus;
  supported_games: string[];
  is_online: boolean;
  remaining_seconds: number;
  current_player_label: string | null;
  current_game: string | null;
}

export type PaymentMethod = "esewa" | "fonepay" | "khalti";
export type PaymentStatus =
  | "unpaid"
  | "pending_verification"
  | "paid"
  | "refunded"
  | "failed";
export type BookingStatus =
  | "pending"
  | "confirmed"
  | "active"
  | "cancelled"
  | "completed"
  | "rejected"
  | "expired";

export interface BookingRow {
  id: string;
  user_id: string;
  pc_id: string;
  booking_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  game_name: string;
  package_name: string | null;
  total_amount: number;
  payment_method: PaymentMethod;
  transaction_id: string | null;
  screenshot_url: string | null;
  payment_status: PaymentStatus;
  booking_status: BookingStatus;
  booking_reference: string;
  notes: string | null;
  expires_at: string | null;
  reminded_15m_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookingView extends BookingRow {
  pc_name: string;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string | null;
  screenshot_signed_url?: string | null;
}

export interface GamingSessionRow {
  id: string;
  user_id: string | null;
  pc_id: string;
  booking_id: string | null;
  game_name: string;
  session_start: string;
  session_end: string;
  session_status: "active" | "completed" | "force_stopped";
  session_token: string;
  created_at: string;
}

export interface QueueRow {
  id: string;
  user_id: string;
  preferred_pc_id: string | null;
  duration_minutes: number;
  game_name: string;
  status: "waiting" | "notified" | "assigned" | "cancelled" | "expired";
  assigned_pc_id: string | null;
  assigned_booking_id: string | null;
  notified_at: string | null;
  created_at: string;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface MaintenanceBlockRow {
  id: string;
  pc_id: string;
  start_time: string;
  end_time: string;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface BookingSettingsRow {
  id: number;
  open_hour: number;
  close_hour: number;
  slot_interval_minutes: number;
  pending_expiry_minutes: number;
  cancellation_cutoff_minutes: number;
  hourly_rate_npr: number;
  timezone: string;
}

export interface LiveActivityItem {
  id: string;
  player_label: string;
  game_name: string;
  pc_name: string;
  status: "playing";
  remaining_seconds: number;
  session_end: string;
}

export interface LiveActivityResponse {
  migration_required: boolean;
  active_players: LiveActivityItem[];
  pcs: PublicGamingPc[];
  summary: {
    available_pcs: number;
    total_pcs: number;
    total_active_sessions: number;
    waiting_customers: number;
    upcoming_bookings: number;
  };
  server_time: string;
}

export interface CalendarSlotItem {
  start_time: string;
  end_time: string;
  label: string;
  state: "available" | "booked" | "mine" | "pending" | "unavailable";
  available_pc_ids: string[];
  booking_id?: string | null;
  booking_reference?: string | null;
}
