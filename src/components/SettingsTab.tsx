import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { Cpu } from "lucide-react";
import { AppConfig, HardwareInfo } from "../types";
import { LanguageToggle, useI18n } from "../i18n";
import { UpdateCard } from "./UpdateCard";

interface Props {
  config: AppConfig;
  hardware: HardwareInfo | null;
  nfcSupported: boolean;
  onUpdateConfig: (next: AppConfig) => void;
  onHud: (msg: string) => void;
}

export function SettingsTab({ config, hardware, nfcSupported, onUpdateConfig, onHud }: Props) {
  const { t } = useI18n();
  const [version, setVersion] = useState("1.1.0");
  const [autostart, setAutostart] = useState<boolean>(config.start_with_windows);
  const [autostartBusy, setAutostartBusy] = useState(false);

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
    invoke<boolean>("get_autostart").then(setAutostart).catch(() => {});
  }, []);

  const toggleAutostart = async () => {
    if (autostartBusy) return;
    const target = !autostart;
    setAutostartBusy(true);
    try {
      const actual = await invoke<boolean>("set_autostart", { enable: target });
      setAutostart(actual);
      onUpdateConfig({ ...config, start_with_windows: actual });
      onHud(actual ? t("Autostart enabled (starts minimized to tray)") : t("Autostart disabled"));
    } catch (e) {
      onHud(t("Autostart error: ") + String(e));
    } finally {
      setAutostartBusy(false);
    }
  };

  const caps = hardware?.capabilities;
  const modules: { name: string; active: boolean }[] = caps
    ? [
        { name: "ATKACPI", active: caps.atkacpi },
        { name: t("Performance Profile"), active: caps.performance_profiles },
        { name: t("Fan & Power"), active: caps.fan_power },
        { name: t("Battery Limit"), active: caps.battery_limit },
        { name: t("GPU MUX Mode"), active: caps.mux_switch },
        { name: t("RGB Lighting"), active: caps.rgb_aura },
        { name: t("NFC Key"), active: caps.nfc_keystone },
        { name: "NVIDIA GPU", active: caps.nvidia_gpu },
        { name: t("Drivers & BIOS"), active: caps.asus_drivers },
      ]
    : [];

  return (
    <div className="space-y-4 max-w-2xl">
      <UpdateCard autoCheckOnLaunch />

      {/* Active Hardware Modules */}
      {caps && (
        <div className="cyber-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-bold tracking-[0.16em] uppercase text-[#00E5FF] flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5" /> {t("Active Hardware Modules")}
            </div>
            <span className="px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-white/10 text-white">
              {caps.device_kind === "desktop" ? t("Desktop Mode") : t("Laptop Mode")}
            </span>
          </div>
          <div className="text-xs text-slate-400 font-mono flex flex-wrap gap-x-4 gap-y-1">
            <span>{t("Support Model")}: <strong className="text-slate-200">{caps.support_model || "-"}</strong></span>
            <span>BIOS: <strong className="text-slate-200">{hardware?.bios_version || "-"}</strong></span>
            <span>{t("Board")}: <strong className="text-slate-200">{hardware?.board_product || "-"}</strong></span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            {modules.map((m) => (
              <div
                key={m.name}
                className={
                  "px-2.5 py-1.5 rounded-xs border text-xs flex items-center justify-between " +
                  (m.active
                    ? "bg-[#00E5FF]/10 border-[#00E5FF]/30 text-white"
                    : "bg-white/[0.03] border-white/10 text-slate-500")
                }
              >
                <span className="truncate font-semibold">{m.name}</span>
                <span
                  className={
                    "text-[9px] font-mono font-bold uppercase ml-1.5 shrink-0 " +
                    (m.active ? "text-[#00E5FF]" : "text-slate-600")
                  }
                >
                  {m.active ? "ON" : "OFF"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="cyber-card p-5 space-y-4">
        <div className="text-sm font-black tracking-wider uppercase text-white">{t("System & Startup")}</div>

        <div className="flex items-center justify-between py-2 border-b border-white/10">
          <div>
            <div className="text-sm font-semibold text-white">{t("Start with Windows")}</div>
            <div className="text-xs text-slate-400">
              {t("Launch SCAR COMMAND minimized to the system tray on sign-in (HKCU Run, no admin required)")}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autostart}
            disabled={autostartBusy}
            onClick={toggleAutostart}
            className="flex items-center gap-2 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <span className={"text-[10px] font-mono font-bold tracking-wider " + (autostart ? "text-[#FF1744]" : "text-slate-500")}>
              {autostart ? "ON" : "OFF"}
            </span>
            <span
              className={
                "relative w-10 h-5 rounded-full border transition-colors " +
                (autostart ? "bg-[#FF1744]/30 border-[#FF1744]" : "bg-white/5 border-white/15")
              }
            >
              <span
                className={
                  "absolute top-0.5 w-3.5 h-3.5 rounded-full transition-all " +
                  (autostart ? "left-[21px] bg-[#FF1744]" : "left-0.5 bg-slate-400")
                }
              />
            </span>
          </button>
        </div>

        <label className="flex items-center justify-between py-2 border-b border-white/10 cursor-pointer">
          <div>
            <div className="text-sm font-semibold text-white">{t("Minimize to System Tray on Close")}</div>
            <div className="text-xs text-slate-400">{t("Keeps NFC Key detection running in the background when the window is closed")}</div>
          </div>
          <input
            type="checkbox"
            checked={config.minimize_to_tray}
            onChange={(e) => onUpdateConfig({ ...config, minimize_to_tray: e.target.checked })}
            className="w-4 h-4 accent-[#00E5FF]"
          />
        </label>

        <div className="flex items-center justify-between py-2 border-b border-white/10">
          <div>
            <div className="text-sm font-semibold text-white">{t("Display language")}</div>
            <div className="text-xs text-slate-400">{t("Choose Korean or English for the interface")}</div>
          </div>
          <LanguageToggle />
        </div>

        <div className="pt-2 text-xs text-slate-400 space-y-1 font-mono">
          <div>{t("App Version:")} SCAR COMMAND v{version} (Rust + Tauri 2 + React)</div>
          <div>{t("Config File:")} %APPDATA%\ScarCommand\config.json</div>
          <div>
            {t("Detected Hardware:")}{" "}
            {hardware ? [hardware.model, hardware.cpu, hardware.gpu].filter(Boolean).join(" · ") : "..."} ·{" "}
            {t("NFC Key (Keystone II compatible)")}: {nfcSupported ? t("Supported") : t("Unsupported")}
          </div>
          <div>{t("Protocols:")} ASUS ATKACPI (0x0022240C) + RGB HID (VID_0B05&amp;PID_19B6) + WinSCard NFC + ASUS Support API</div>
        </div>
      </div>
    </div>
  );
}
