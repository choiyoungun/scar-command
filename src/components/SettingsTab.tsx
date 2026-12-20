import { Settings } from "lucide-react";
import { AppConfig, HardwareInfo } from "../types";
import { UpdateCard } from "./UpdateCard";
import { LanguageToggle, useI18n } from "../i18n";

interface Props {
  config: AppConfig;
  onUpdateConfig: (next: AppConfig) => void;
  hardware?: HardwareInfo | null;
  nfcSupported?: boolean;
}

export function SettingsTab({ config, onUpdateConfig, hardware, nfcSupported }: Props) {
  const { t } = useI18n();
  return (
    <div className="max-w-2xl space-y-4">
      <UpdateCard autoCheckOnLaunch />

      <div className="cyber-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-[#00E5FF]" />
          <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("Application & System Tray")}</h2>
        </div>

        <label className="flex items-center justify-between py-2 border-b border-white/10 cursor-pointer">
          <div>
            <div className="text-sm font-semibold text-white">{t("Start with Windows")}</div>
            <div className="text-xs text-slate-400">{t("Launch SCAR COMMAND automatically at Windows sign-in (HKCU\\...\\Run)")}</div>
          </div>
          <input
            type="checkbox"
            checked={config.start_with_windows}
            onChange={(e) => onUpdateConfig({ ...config, start_with_windows: e.target.checked })}
            className="w-4 h-4 accent-[#FF1744]"
          />
        </label>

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
          <div>{t("App Version:")} SCAR COMMAND v1.0.0 (Rust + Tauri 2 + React)</div>
          <div>{t("Config File:")} %APPDATA%\ScarCommand\config.json</div>
          <div>{t("Detected Hardware:")} {hardware ? [hardware.model, hardware.cpu, hardware.gpu].filter(Boolean).join(" · ") : "..."} · {t("NFC Key (Keystone II compatible)")}: {nfcSupported ? t("Supported") : t("Unsupported")}</div>
          <div>{t("Protocols:")} ASUS ATKACPI (0x0022240C) + RGB HID (VID_0B05&amp;PID_19B6) + WinSCard NFC</div>
        </div>
      </div>
    </div>
  );
}
