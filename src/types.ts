export interface AuraConfig {
  mode: "static" | "breathing" | "color_cycle" | "rainbow" | "strobing" | "off";
  primary_color: string;
  secondary_color: string;
  brightness: number;
  speed: "slow" | "medium" | "fast";
}

export interface FanCurve {
  temps: number[];
  speeds: number[];
}

export interface KeystoneInsertActions {
  switch_perf_mode: boolean;
  perf_mode: number;
  switch_aura: boolean;
  aura_mode: string;
  aura_color: string;
  aura_brightness: number;
  mount_shadow_vault: boolean;
  open_vault_explorer: boolean;
  launch_app: boolean;
  launch_app_path: string;
  show_hud: boolean;
}

export interface KeystoneRemoveActions {
  unmount_shadow_vault: boolean;
  lock_workstation: boolean;
  minimize_all_windows: boolean;
  switch_perf_mode: boolean;
  perf_mode: number;
  dim_or_off_aura: boolean;
  aura_brightness: number;
  show_hud: boolean;
}

export interface KeystoneConfig {
  enabled: boolean;
  registered_uid: string | null;
  restrict_to_registered_uid: boolean;
  vault_size_mb: number;
  vault_drive_letter: string;
  insert_actions: KeystoneInsertActions;
  remove_actions: KeystoneRemoveActions;
}

export interface AppConfig {
  performance_mode: number;
  battery_limit: number;
  panel_overdrive: boolean;
  cpu_pl1: number;
  cpu_pl2: number;
  gpu_dynamic_boost: number;
  gpu_temp_target: number;
  cpu_fan_curve: FanCurve;
  gpu_fan_curve: FanCurve;
  aura: AuraConfig;
  keystone: KeystoneConfig;
  start_with_windows: boolean;
  minimize_to_tray: boolean;
}

export interface AcpiSnapshot {
  available: boolean;
  performance_mode: number;
  cpu_fan_rpm: number;
  gpu_fan_rpm: number;
  mid_fan_rpm: number;
  cpu_temp: number;
  gpu_temp_acpi: number;
  gpu_mux_ultimate: boolean;
  gpu_eco: boolean;
  overdrive: boolean;
}

export interface GpuTelemetry {
  name: string;
  temp_c: number;
  load_pct: number;
  vram_used_mb: number;
  vram_total_mb: number;
  power_w: number;
}

export interface SystemTelemetry {
  cpu_usage_pct: number;
  ram_used_gb: number;
  ram_total_gb: number;
  acpi: AcpiSnapshot;
  gpu: GpuTelemetry | null;
}

export interface KeystoneStatus {
  reader_name: string | null;
  present: boolean;
  uid: string | null;
  authorized: boolean;
  last_event: string;
}

export interface DisplayInfo {
  current_hz: number;
  supported_hz: number[];
  width: number;
  height: number;
}

export interface VaultStatus {
  path: string;
  exists: boolean;
  mounted: boolean;
  drive_letter: string;
  size_mb: number;
}

export interface HardwareInfo {
  model: string;
  short_model: string;
  manufacturer: string;
  cpu: string;
  gpu: string | null;
  gpu_vram_gb: number | null;
}

export type TabId = "dashboard" | "fans" | "aura" | "keystone" | "settings";
