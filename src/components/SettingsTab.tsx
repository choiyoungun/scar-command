import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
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
  const [version, setVersion] = useState("1.0.1");
  const [autostart, setAutostart] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [autostartErr, setAutostartErr] = useState<string | null>(null);
  useEffect(() => {
    invoke<boolean>("get_autostart")
      .then(setAutostart)
      .catch((e) => {
        setAutostart(config.start_with_windows);
        setAutostartErr(String(e));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggleAutostart = async () => {
    if (autostartBusy || autostart === null) return;
    setAutostartBusy(true);
    setAutostartErr(null);
    try {
      const actual = await invoke<boolean>("set_autostart", { enable: !autostart });
      setAutostart(actual);
    } catch (e) {
      setAutostartErr(String(e));
      invoke<boolean>("get_autostart").then(setAutostart).catch(() => {});
    } finally {
      setAutostartBusy(false);
    }
  };

  useEffect(() => {
    import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then(setVersion)
      .catch(() => {});
  }, []);
  return (
    <div className="max-w-2xl space-y-4">
      <UpdateCard autoCheckOnLaunch />

      <div className="cyber-card p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Settings className="w-4 h-4 text-[#00E5FF]" />
          <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("Application & System Tray")}</h2>
        </div>

        <div className="flex items-center justify-between py-2 border-b border-white/10">
          <div>
            <div className="text-sm font-semibold text-white">{t("Launch at Windows startup")}</div>
            <div className="text-xs text-slate-400">{t("Starts SCAR COMMAND quietly in the tray when you sign in to Windows (no admin rights needed)")}</div>
            {autostartErr && <div className="text-[11px] text-[#FF1744] mt-0.5">{t("Startup setting error: ")}{autostartErr}</div>}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autostart === true}
            aria-label={t("Launch at Windows startup")}
            disabled={autostartBusy || autostart === null}
            onClick={toggleAutostart}
            className="flex items-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
          >
            <span className={"text-[10px] font-black tracking-widest font-mono " + (autostart ? "text-[#FF1744]" : "text-slate-500")}>
              {autostart === null ? "..." : autostart ? "ON" : "OFF"}
            </span>
            <span
              className={
                "relative w-10 h-5 rounded-full border transition-all " +
                (autostart
                  ? "bg-[#FF1744]/30 border-[#FF1744] shadow-[0_0_12px_rgba(255,23,68,0.45)]"
                  : "bg-white/5 border-white/20")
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
          <div>{t("Detected Hardware:")} {hardware ? [hardware.model, hardware.cpu, hardware.gpu].filter(Boolean).join(" · ") : "..."} · {t("NFC Key (Keystone II compatible)")}: {nfcSupported ? t("Supported") : t("Unsupported")}</div>
          <div>{t("Protocols:")} ASUS ATKACPI (0x0022240C) + RGB HID (VID_0B05&amp;PID_19B6) + WinSCard NFC</div>
        </div>
      </div>
    </div>
  );
}
