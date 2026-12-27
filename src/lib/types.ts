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
