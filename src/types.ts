export type MsiEffect = "overlap" | "static" | "breathing" | "wave" | "radar"
  | "whirlpool" | "horizon" | "ripple" | "reactive" | "off";

export interface MsiKeyboardStatus {
  connected: boolean;
  model: string | null;
  vid: string | null;
  pid: string | null;
  effect: MsiEffect | null;
  color: [number, number, number] | null;
  brightness: number | null;
  speed: number | null;
}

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

export interface KeyRemap {
  id: string;
  from_key: string;
  to_key: string;
  enabled: boolean;
}

export interface KeyboardMacro {
  id: string;
  name: string;
  trigger_key: string;
  require_ctrl: boolean;
  require_alt: boolean;
  text: string;
  enabled: boolean;
}

export interface KeyboardCtlConfig {
  win_key_lock: boolean;
  caps_lock_mode: "normal" | "disable" | "ctrl";
  remaps: KeyRemap[];
  macros: KeyboardMacro[];
}

export interface BatteryLimitStatus {
  applied: boolean;
  error: string | null;
  percent: number | null;
  over_limit: boolean;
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
  keyboard?: KeyboardCtlConfig;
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

export interface AmdSample {
  name: string;
  vendor: number;
  device: number;
  subsystem_vendor: number;
  subsystem: number;
  edge: number | null;
  hotspot: number | null;
  memory_temp: number | null;
  rpm: number | null;
  fan: number | null;
  power: number | null;
  core: number | null;
  memory: number | null;
  voltage: number | null;
  activity: number | null;
  total: number | null;
  used: number | null;
}

export interface AmdSetting {
  id: number;
  min: number;
  max: number;
  value: number;
  default: number;
}

export interface AmdRgb {
  mode: number;
  color: [number, number, number];
}

export interface GpuTelemetry {
  core_mhz?: number | null;
  memory_mhz?: number | null;
  fan_rpm?: number | null;
  fan_pct?: number | null;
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

export interface Capabilities {
  device_kind: "laptop" | "desktop";
  atkacpi: boolean;
  performance_profiles: boolean;
  fan_power: boolean;
  battery_limit: boolean;
  mux_switch: boolean;
  rgb_aura: boolean;
  nfc_keystone: boolean;
  nvidia_gpu: boolean;
  asus_drivers: boolean;
  amd_gpu: boolean;
  asus_gpu_rgb: boolean;
  razer_mouse: boolean;
  support_model: string;
}

export interface HardwareInfo {
  model: string;
  short_model: string;
  manufacturer: string;
  board_vendor: string;
  board_product: string;
  bios_version: string;
  is_asus: boolean;
  device_kind: "laptop" | "desktop";
  cpu: string;
  gpu: string | null;
  gpu_vram_gb: number | null;
  capabilities: Capabilities;
}

export interface DriverUpdateItem {
  category: string;
  title: string;
  description: string;
  latest_version: string;
  local_version: string | null;
  release_date: string;
  file_size: string;
  download_url: string;
  is_bios: boolean;
  status: "up_to_date" | "update_available" | "unknown";
}

export interface AsusUpdateReport {
  model: string;
  queried_model: string;
  local_bios: string;
  bios_items: DriverUpdateItem[];
  driver_items: DriverUpdateItem[];
  updates_available: number;
  fetched_at: string;
}

export interface PowerPlan {
  guid: string;
  name: string;
  active: boolean;
}

export interface PowerOptionsSnapshot {
  available: boolean;
  plans: PowerPlan[];
  active_plan_guid: string;
  cpu_boost_ac: number;
  cpu_boost_dc: number;
  screen_off_ac_min: number;
  screen_off_dc_min: number;
  sleep_ac_min: number;
  sleep_dc_min: number;
  lid_action_ac: number;
  lid_action_dc: number;
}

export interface RazerMouseStatus {
  connected: boolean;
  device_name: string;
  pid: number;
  connection_type: "wired" | "wireless";
  battery_pct: number | null;
  charging: boolean | null;
  dpi_x: number | null;
  dpi_y: number | null;
  polling_rate_hz: number | null;
  logo_brightness: number | null;
  rgb_supported: boolean;
}

export interface KeyboardDeviceInfo {
  name: string;
  connection_type: "bluetooth" | "usb";
  instance_id: string;
  battery_pct: number | null;
}


export interface PowerCfgItemStatus {
  id: "pcie_aspm" | "wifi_power" | "usb_suspend" | string;
  ac_value: number | null;
  dc_value: number | null;
  optimized: boolean;
}

export interface AdapterPropStatus {
  adapter_name: string;
  keyword: string;
  display_name: string;
  current_value: string;
  target_value: string;
  optimized: boolean;
}

export interface NetStabilizeStatus {
  available: boolean;
  is_elevated: boolean;
  fast_startup_disabled: boolean | null;
  powercfg_items: PowerCfgItemStatus[];
  wmi_total_targets: number;
  wmi_disabled_count: number;
  wmi_requires_admin: boolean;
  adapter_props: AdapterPropStatus[];
  all_optimized: boolean;
  summary_note: string;
}

export interface NetStabilizeRequest {
  fast_startup: boolean;
  powercfg: boolean;
  wmi_power_mgmt: boolean;
  adapter_advanced: boolean;
  restore_fast_startup?: boolean;
}

export interface NetStabilizeApplyResult {
  ok: boolean;
  message: string;
  status: NetStabilizeStatus;
}

export interface CatalogDriverItem {
  device_name: string;
  device_class: "Wi-Fi" | "Ethernet" | "Bluetooth" | string;
  manufacturer: string;
  hardware_id: string;
  queried_id: string;
  installed_version: string;
  installed_date: string;
  catalog_update_id: string | null;
  catalog_title: string | null;
  catalog_version: string | null;
  catalog_date: string | null;
  catalog_size: string | null;
  catalog_products: string | null;
  status: "update_available" | "up_to_date" | "not_found";
  is_realtek_lan: boolean;
}

export interface CatalogScanReport {
  items: CatalogDriverItem[];
  updates_available: number;
  fetched_at: string;
}

export interface CatalogInstallResult {
  ok: boolean;
  update_id: string;
  cab_url: string;
  signature_verified: boolean;
  signer_subject: string;
  realtek_power_reapplied: boolean;
  message: string;
}

export interface CatalogBatchInstallItem {
  update_id: string;
  hardware_id?: string | null;
  title?: string | null;
  category?: string | null;
  is_realtek_lan?: boolean | null;
}

export interface CatalogBatchItemResult {
  update_id: string;
  title: string;
  ok: boolean;
  reboot_required: boolean;
  message: string;
}

export interface CatalogBatchInstallResult {
  total: number;
  succeeded: number;
  failed: number;
  reboot_required: boolean;
  realtek_power_reapplied: boolean;
  results: CatalogBatchItemResult[];
}

export type TabId =
  | "dashboard"
  | "fans"
  | "power"
  | "aura"
  | "gpu"
  | "razer"
  | "keyboard"
  | "keystone"
  | "drivers"
  | "settings";
