import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { AppConfig, AuraConfig, DisplayInfo, FanCurve, HardwareInfo, KeystoneStatus, SystemTelemetry, TabId, VaultStatus } from "./types";
import { TitleBar } from "./components/TitleBar";
import { useI18n } from "./i18n";
import { Sidebar } from "./components/Sidebar";
import { KeystoneBadge } from "./components/KeystoneBadge";
import { DashboardTab } from "./components/DashboardTab";
import { FansPowerTab } from "./components/FansPowerTab";
import { AuraTab } from "./components/AuraTab";
import { KeystoneTab } from "./components/KeystoneTab";
import { DriversTab } from "./components/DriversTab";
import { PowerOptionsTab } from "./components/PowerOptionsTab";
import { GpuTab } from "./components/GpuTab";
import { RazerMouseTab } from "./components/RazerMouseTab";
import { KeyboardTab } from "./components/KeyboardTab";
import { SettingsTab } from "./components/SettingsTab";

export default function App() {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>("dashboard");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [keystone, setKeystone] = useState<KeystoneStatus | null>(null);
  const [displayInfo, setDisplayInfo] = useState<DisplayInfo | null>(null);
  const [vault, setVault] = useState<VaultStatus | null>(null);
  const [auraPresent, setAuraPresent] = useState(false);
  const [hud, setHud] = useState<string | null>(null);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);

  const showHud = (msg: string) => {
    setHud(msg);
    setTimeout(() => setHud((cur) => (cur === msg ? null : cur)), 3200);
  };

  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    let disposed = false;
    const sync = () => {
      if (!disposed) document.documentElement.classList.toggle("app-paused", !active || document.hidden);
    };
    document.addEventListener("visibilitychange", sync);
    sync();
    const unlisten = listen<boolean>("window-visibility", ({ payload }) => {
      receivedEvent = true;
      active = payload;
      sync();
    });
    // Startup may have hidden the window before the listener was registered.
    unlisten.then(() => invoke<boolean>("is_window_active")).then((initial) => {
      if (!receivedEvent) active = initial;
      sync();
    }).catch(console.error);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", sync);
      void unlisten.then((stop) => stop()).catch(console.error);
      document.documentElement.classList.remove("app-paused");
    };
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [cfg, tel, ks, disp, vlt, auraOk, hw] = await Promise.all([
          invoke<AppConfig>("get_config"),
          invoke<SystemTelemetry>("get_telemetry"),
          invoke<KeystoneStatus>("get_keystone_status"),
          invoke<DisplayInfo>("get_display_info"),
          invoke<VaultStatus>("get_vault_status"),
          invoke<boolean>("is_aura_present"),
          invoke<HardwareInfo>("get_hardware_info").catch(() => null),
        ]);
        setConfig(cfg);
        setTelemetry(tel);
        setKeystone(ks);
        setDisplayInfo(disp);
        setVault(vlt);
        setAuraPresent(auraOk);
        if (hw) setHardware(hw);
      } catch (e) {
        showHud(t("Init error: ") + String(e));
      }
    })();

    const unlistenTel = listen<SystemTelemetry>("telemetry-update", (e) => setTelemetry(e.payload));
    const unlistenKs = listen<KeystoneStatus>("keystone-event", (e) => {
      setKeystone(e.payload);
      showHud(t(e.payload.last_event) + (e.payload.uid ? ` [${e.payload.uid}]` : ""));
      invoke<VaultStatus>("get_vault_status").then(setVault).catch(() => {});
    });

    return () => {
      unlistenTel.then((f) => f());
      unlistenKs.then((f) => f());
    };
  }, []);

  // Graceful fallback to dashboard when active tab is hidden by detected capabilities
  useEffect(() => {
    const caps = hardware?.capabilities;
    const acpiOk = telemetry?.acpi.available ?? false;
    const nfcOk = Boolean(keystone?.reader_name);
    if (tab === "gpu" && !caps?.amd_gpu) setTab("dashboard");
    else if (tab === "fans" && (!acpiOk || (caps && !caps.fan_power))) setTab("dashboard");
    else if (tab === "aura" && (!auraPresent || (caps && !caps.rgb_aura))) setTab("dashboard");
    else if (tab === "keystone" && (!nfcOk || (caps && !caps.nfc_keystone))) setTab("dashboard");
    else if (tab === "drivers" && caps && !caps.asus_drivers) setTab("dashboard");
  }, [tab, hardware, telemetry?.acpi.available, auraPresent, keystone?.reader_name]);

  const updateConfig = async (next: AppConfig) => {
    setConfig(next);
    try {
      await invoke("save_app_config", { cfg: next });
    } catch (e) {
      showHud(t("Config save error: ") + String(e));
    }
  };

  if (!config) {
    return (
      <div className="h-screen w-screen flex flex-col bg-[#08090D] text-slate-300 font-mono text-sm">
        <TitleBar />
        <div className="flex-1 flex items-center justify-center">INITIALIZING SCAR COMMAND...</div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden text-slate-100">
      <TitleBar subtitle={hardware ? [hardware.model, hardware.cpu, hardware.gpu].filter(Boolean).join(" · ") : undefined} />
      <div className="flex-1 flex min-h-0 overflow-hidden">
      <Sidebar
        hardware={hardware}
        active={tab}
        onSelect={setTab}
        acpiOk={telemetry?.acpi.available ?? false}
        auraOk={auraPresent}
        nfcOk={Boolean(keystone?.reader_name)}
      />

      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="h-16 px-6 border-b border-white/10 bg-[#0B0D14]/95 flex items-center justify-between shrink-0">
          <div>
            <h1 className="text-lg font-black tracking-[0.14em] uppercase text-white">
              {tab === "dashboard" && t("Command Center")}
              {tab === "fans" && t("Thermal & Power Matrix")}
              {tab === "aura" && t("RGB Lighting (Aura compatible)")}
              {tab === "keystone" && t("NFC Key (Keystone II compatible)")}
              {tab === "drivers" && t("Drivers & BIOS")}
              {tab === "settings" && t("System Settings")}
            </h1>
            <div className="text-[11px] text-slate-400 font-mono">
              {hardware
                ? [hardware.model, hardware.cpu, hardware.gpu ? hardware.gpu + (hardware.gpu_vram_gb ? ` · ${hardware.gpu_vram_gb}GB` : "") : null]
                    .filter(Boolean)
                    .join(" · ")
                : t("Detecting hardware...")}
            </div>
          </div>
          {hardware?.capabilities.device_kind === "desktop" ? (
          <span className="px-2.5 py-1 rounded-xs border border-[#00E5FF]/35 bg-[#00E5FF]/10 text-[10px] font-mono font-bold tracking-widest uppercase text-[#00E5FF]">
            {t("Desktop Mode")}
          </span>
        ) : keystone?.reader_name && (hardware ? hardware.capabilities.nfc_keystone : true) ? (
          <KeystoneBadge status={keystone} onClick={() => setTab("keystone")} />
        ) : null}
        </header>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === "dashboard" && (
            <DashboardTab
              hardware={hardware}
              config={config}
              telemetry={telemetry}
              displayInfo={displayInfo}
              onPerfMode={async (mode) => {
                try {
                  await invoke("set_performance_mode", { mode });
                  setConfig({ ...config, performance_mode: mode });
                  showHud(`${t("Performance Mode")} → ${t(mode === 1 ? "TURBO" : mode === 2 ? "SILENT" : "BALANCED")}`);
                } catch (e) {
                  showHud(t("ACPI Error: ") + String(e));
                }
              }}
              onGpuMode={async (mode) => {
                try {
                  const msg = await invoke<string>("set_gpu_mode", { mode });
                  showHud(msg);
                } catch (e) {
                  showHud(t("GPU Mode Error: ") + String(e));
                }
              }}
              onBatteryLimit={async (percent) => {
                setConfig({ ...config, battery_limit: percent });
                try {
                  await invoke("set_battery_limit", { percent });
                  showHud(`${t("Battery Charge Limit")} → ${percent}%`);
                } catch (e) {
                  showHud(t("Battery Limit Error: ") + String(e));
                }
              }}
              onRefreshRate={async (hz) => {
                try {
                  await invoke("set_refresh_rate", { hz });
                  const d = await invoke<DisplayInfo>("get_display_info");
                  setDisplayInfo(d);
                  showHud(`${t("Display Refresh")} → ${hz}Hz`);
                } catch (e) {
                  showHud(t("Display Error: ") + String(e));
                }
              }}
              onOverdrive={async (enable) => {
                setConfig({ ...config, panel_overdrive: enable });
                try {
                  await invoke("set_panel_overdrive", { enable });
                  showHud(`${t("Panel Overdrive")} → ${enable ? "ON" : "OFF"}`);
                } catch (e) {
                  showHud(t("Overdrive Error: ") + String(e));
                }
              }}
            />
          )}

          {tab === "fans" && (
            <FansPowerTab
              config={config}
              onApplyFanCurve={async (isGpu: boolean, curve: FanCurve) => {
                try {
                  await invoke("apply_fan_curve", { isGpu, curve });
                  showHud(t("{fan} Custom Fan Curve Applied", { fan: isGpu ? "GPU" : "CPU" }));
                } catch (e) {
                  showHud(t("Fan Curve Error: ") + String(e));
                }
              }}
              onApplyPower={async (pl1, pl2, gpuBoost, gpuTemp) => {
                try {
                  await invoke("apply_power_limits", { pl1, pl2, gpuBoost, gpuTemp });
                  showHud(t("Power Limits Applied (PL1 {pl1}W / PL2 {pl2}W / GPU +{boost}W)", { pl1, pl2, boost: gpuBoost }));
                } catch (e) {
                  showHud(t("Power Limit Error: ") + String(e));
                }
              }}
            />
          )}

          {tab === "aura" && (
            <AuraTab
              aura={config.aura}
              auraPresent={auraPresent}
              onApply={async (auraCfg: AuraConfig) => {
                setConfig({ ...config, aura: auraCfg });
                try {
                  await invoke("apply_aura", { auraCfg });
                  // Applied silently in real time
                } catch (e) {
                  showHud(t("RGB HID Error: ") + String(e));
                }
              }}
            />
          )}

          {tab === "keystone" && (
            <KeystoneTab
              config={config}
              status={keystone}
              vault={vault}
              onUpdateConfig={updateConfig}
              onRegisterUid={async () => {
                try {
                  const uid = await invoke<string>("register_current_keystone");
                  setConfig({ ...config, keystone: { ...config.keystone, registered_uid: uid } });
                  showHud(t("NFC Key UID Bound: {uid}", { uid }));
                } catch (e) {
                  showHud(String(e));
                }
              }}
              onTestAction={async (kind) => {
                try {
                  const msg = await invoke<string>("test_keystone_action", { kind });
                  showHud(msg);
                } catch (e) {
                  showHud(String(e));
                }
              }}
              onVaultCreate={async () => {
                try {
                  const msg = await invoke<string>("create_shadow_vault");
                  setVault(await invoke<VaultStatus>("get_vault_status"));
                  showHud(msg);
                } catch (e) {
                  showHud(t("Vault Error: ") + String(e));
                }
              }}
              onVaultMount={async () => {
                try {
                  const msg = await invoke<string>("mount_shadow_vault", { openExplorer: config.keystone.insert_actions.open_vault_explorer });
                  setVault(await invoke<VaultStatus>("get_vault_status"));
                  showHud(msg);
                } catch (e) {
                  showHud(t("Vault Mount Error: ") + String(e));
                }
              }}
              onVaultUnmount={async () => {
                try {
                  const msg = await invoke<string>("unmount_shadow_vault");
                  setVault(await invoke<VaultStatus>("get_vault_status"));
                  showHud(msg);
                } catch (e) {
                  showHud(t("Vault Unmount Error: ") + String(e));
                }
              }}
            />
          )}

          {tab === "power" && <PowerOptionsTab hardware={hardware} onHud={showHud} />}
          {tab === "gpu" && hardware?.capabilities?.amd_gpu && <GpuTab rgb={hardware.capabilities.asus_gpu_rgb} />}
          {tab === "razer" && <RazerMouseTab onHud={showHud} />}
          {tab === "keyboard" && <KeyboardTab onHud={showHud} />}
          {tab === "drivers" && <DriversTab hardware={hardware} onHud={showHud} />}

          {tab === "settings" && (
            <SettingsTab
              config={config}
              onUpdateConfig={updateConfig}
              hardware={hardware}
              nfcSupported={Boolean(keystone?.reader_name)}
              onHud={showHud}
            />
          )}
        </div>
      </main>
      </div>

      {/* Gaming HUD Toast */}
      {hud && (
        <div className="fixed bottom-5 right-6 z-50 cyber-card cyber-card-crimson px-5 py-3 bg-[#0E1118]/95 text-xs font-bold tracking-wider text-white shadow-[0_0_30px_rgba(255,23,68,0.4)]">
          <span className="text-[#FF1744] mr-2">▶</span>
          {hud}
        </div>
      )}
    </div>
  );
}

