import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BatteryCharging, Crosshair, Gauge, Mouse, Palette, RefreshCw } from "lucide-react";
import { RazerMouseStatus } from "../types";
import { useI18n } from "../i18n";

interface Props {
  onHud: (msg: string) => void;
}

const dpiPresets = [400, 800, 1600, 3200];
const pollingRates = [125, 500, 1000];
const rgbModes = [
  { id: "static", label: "Static" },
  { id: "breathing", label: "Breathing" },
  { id: "spectrum", label: "Spectrum" },
  { id: "off", label: "Off" },
] as const;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return [0, 255, 102];
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export function RazerMouseTab({ onHud }: Props) {
  const { t } = useI18n();
  const [status, setStatus] = useState<RazerMouseStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [dpiDraft, setDpiDraft] = useState(800);
  const [rgbMode, setRgbMode] = useState<"static" | "breathing" | "spectrum" | "off">("static");
  const [rgbColor, setRgbColor] = useState("#00FF66");
  const [brightness, setBrightness] = useState(200);

  const refresh = async () => {
    setLoading(true);
    try {
      const s = await invoke<RazerMouseStatus>("get_razer_mouse_status");
      setStatus(s);
      if (s.dpi_x) setDpiDraft(s.dpi_x);
      if (s.logo_brightness !== null) setBrightness(s.logo_brightness);
    } catch (e) {
      onHud(t("Razer HID Error: ") + String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const applyDpi = async (dpi: number) => {
    setDpiDraft(dpi);
    try {
      const next = await invoke<RazerMouseStatus>("set_razer_dpi", { dpiX: dpi, dpiY: dpi });
      setStatus(next);
      onHud(t("Razer DPI set → {dpi}", { dpi }));
    } catch (e) {
      onHud(t("Razer HID Error: ") + String(e));
    }
  };

  const applyPolling = async (hz: number) => {
    try {
      const next = await invoke<RazerMouseStatus>("set_razer_polling_rate", { hz });
      setStatus(next);
      onHud(t("Polling Rate set → {hz} Hz", { hz }));
    } catch (e) {
      onHud(t("Razer HID Error: ") + String(e));
    }
  };

  const applyRgb = async (
    nextMode: "static" | "breathing" | "spectrum" | "off",
    nextColor: string,
    nextBright: number
  ) => {
    setRgbMode(nextMode);
    setRgbColor(nextColor);
    setBrightness(nextBright);
    const [r, g, b] = hexToRgb(nextColor);
    try {
      const next = await invoke<RazerMouseStatus>("set_razer_rgb", {
        mode: nextMode,
        r,
        g,
        b,
        brightness: nextBright,
      });
      setStatus(next);
    } catch (e) {
      onHud(t("Razer HID Error: ") + String(e));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black tracking-wider uppercase text-white flex items-center gap-2">
            <Mouse className="w-5 h-5 text-[#22C55E]" />
            {status?.device_name || t("Razer Mouse Control")}
          </h2>
          <p className="text-xs text-slate-400">
            {t("Direct USB HID control (VID_1532 · zero Razer Synapse required)")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {status?.connected && (
            <span className="px-2.5 py-1 text-[11px] font-mono font-bold rounded-xs border border-[#22C55E]/40 bg-[#22C55E]/10 text-[#22C55E] uppercase">
              {(status.connection_type === "wireless" ? t("WIRELESS") : t("WIRED")) + " · PID 0x" + status.pid.toString(16).toUpperCase().padStart(4, "0")}
            </span>
          )}
          <button
            onClick={refresh}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-xs border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={"w-3.5 h-3.5 " + (loading ? "animate-spin" : "")} />
            {t("Refresh")}
          </button>
        </div>
      </div>

      {/* Battery & Live Telemetry */}
      <div className="grid grid-cols-3 gap-4">
        <div className="cyber-card p-4 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
            <BatteryCharging className="w-3.5 h-3.5 text-[#22C55E]" />
            {t("Battery")}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-white">
              {status?.battery_pct !== null && status?.battery_pct !== undefined ? String(status.battery_pct) + "%" : "--"}
            </span>
            {status?.charging && (
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-xs bg-[#22C55E]/20 text-[#22C55E]">
                {t("CHARGING")}
              </span>
            )}
          </div>
          <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#22C55E] transition-all"
              style={{ width: String(status?.battery_pct ?? 0) + "%" }}
            />
          </div>
        </div>

        <div className="cyber-card p-4 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5 text-[#00E5FF]" />
            {t("Current DPI")}
          </div>
          <div className="text-2xl font-black font-mono text-[#00E5FF]">
            {status?.dpi_x ?? dpiDraft}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">X / Y SYNCED</div>
        </div>

        <div className="cyber-card p-4 space-y-1">
          <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
            <Gauge className="w-3.5 h-3.5 text-[#FF1744]" />
            {t("Polling Rate")}
          </div>
          <div className="text-2xl font-black font-mono text-[#FF1744]">
            {status?.polling_rate_hz ? String(status.polling_rate_hz) + " Hz" : "--"}
          </div>
          <div className="text-[10px] text-slate-500 font-mono">USB REPORT RATE</div>
        </div>
      </div>

      {/* DPI Control */}
      <div className="cyber-card p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400">{t("DPI Sensitivity")}</div>
          <span className="font-mono text-sm font-black text-[#00E5FF]">{dpiDraft} DPI</span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {dpiPresets.map((p) => (
            <button
              key={p}
              onClick={() => applyDpi(p)}
              className={
                "py-2 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                (dpiDraft === p
                  ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                  : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
              }
            >
              {p} DPI
            </button>
          ))}
        </div>
        <input
          type="range"
          min={100}
          max={20000}
          step={50}
          value={dpiDraft}
          onChange={(e) => setDpiDraft(Number(e.target.value))}
          onMouseUp={() => applyDpi(dpiDraft)}
          onKeyUp={() => applyDpi(dpiDraft)}
          className="w-full accent-[#00E5FF] cursor-pointer"
        />
        <div className="flex justify-between text-[10px] font-mono text-slate-500">
          <span>100</span>
          <span>5000</span>
          <span>10000</span>
          <span>15000</span>
          <span>20000</span>
        </div>
      </div>

      {/* Polling Rate & Logo RGB */}
      <div className="grid grid-cols-2 gap-4">
        <div className="cyber-card p-4 space-y-3">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400">{t("Polling Rate")}</div>
          <div className="grid grid-cols-3 gap-2">
            {pollingRates.map((hz) => (
              <button
                key={hz}
                onClick={() => applyPolling(hz)}
                className={
                  "py-2.5 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                  (status?.polling_rate_hz === hz
                    ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                    : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                }
              >
                {hz} Hz
              </button>
            ))}
          </div>
        </div>

        {status?.rgb_supported && (
          <div className="cyber-card p-4 space-y-3">
            <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
              <Palette className="w-3.5 h-3.5 text-[#22C55E]" />
              {t("Logo RGB")}
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {rgbModes.map((m) => (
                <button
                  key={m.id}
                  onClick={() => applyRgb(m.id, rgbColor, brightness)}
                  className={
                    "py-1.5 text-[11px] font-bold rounded-xs border cursor-pointer " +
                    (rgbMode === m.id
                      ? "bg-[#22C55E]/20 border-[#22C55E] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {t(m.label)}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <span>{t("Color")}</span>
                <input
                  type="color"
                  value={rgbColor}
                  onChange={(e) => applyRgb(rgbMode, e.target.value, brightness)}
                  className="w-8 h-6 bg-transparent cursor-pointer"
                />
              </label>
              <div className="flex-1 flex items-center gap-2">
                <span className="text-[11px] text-slate-400">{t("Brightness")}</span>
                <input
                  type="range"
                  min={0}
                  max={255}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  onMouseUp={() => applyRgb(rgbMode, rgbColor, brightness)}
                  className="flex-1 accent-[#22C55E] cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
