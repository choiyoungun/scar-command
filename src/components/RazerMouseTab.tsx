import { useEffect, useRef, useState } from "react";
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

// ---------------------------------------------------------------------------
// Logo RGB live preview: original, trademark-free top-down gaming mouse silhouette
// ---------------------------------------------------------------------------
type LogoRgbMode = "static" | "breathing" | "spectrum" | "off";

const scarMousePreviewCss = `
@keyframes scarMouseBreath {
  0%, 100% { opacity: 0.12; }
  50% { opacity: 1; }
}
@keyframes scarMouseSpectrum {
  0% { filter: hue-rotate(0deg); }
  100% { filter: hue-rotate(360deg); }
}
.scar-mouse-led-breath { animation: scarMouseBreath 3.2s ease-in-out infinite; }
.scar-mouse-led-spectrum { animation: scarMouseSpectrum 6s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .scar-mouse-led-breath, .scar-mouse-led-spectrum { animation: none; }
}
`;

const MOUSE_SHELL =
  "M60 4 C82 4 95 17 97 42 C99 66 96 86 98 108 C100 132 95 154 82 168 C74 176 46 176 38 168 C25 154 20 132 22 108 C24 86 21 66 23 42 C25 17 38 4 60 4 Z";

function MouseLogoPreview({ mode, color, brightness }: { mode: LogoRgbMode; color: string; brightness: number }) {
  // Device brightness is 0-255
  const level = Math.max(0, Math.min(1, brightness / 255));
  const lit = mode !== "off" && level > 0;
  const ledColor = mode === "spectrum" ? "#FF2BD6" : color;
  const animClass = !lit ? "" : mode === "breathing" ? "scar-mouse-led-breath" : mode === "spectrum" ? "scar-mouse-led-spectrum" : "";

  return (
    <div
      className="shrink-0 w-[84px] h-[124px] flex items-center justify-center rounded-xs border border-white/10 bg-black/30"
      role="img"
      aria-label={"Logo RGB preview: " + mode + " " + Math.round(level * 100) + "%"}
    >
      <style>{scarMousePreviewCss}</style>
      <svg viewBox="0 0 120 182" width="72" height="110" aria-hidden="true">
        <defs>
          <linearGradient id="scarMouseShellGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1B2230" />
            <stop offset="1" stopColor="#0B0F17" />
          </linearGradient>
          <radialGradient id="scarMouseGlowGrad" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor={ledColor} stopOpacity="0.85" />
            <stop offset="0.55" stopColor={ledColor} stopOpacity="0.25" />
            <stop offset="1" stopColor={ledColor} stopOpacity="0" />
          </radialGradient>
          <clipPath id="scarMouseShellClip">
            <path d={MOUSE_SHELL} />
          </clipPath>
        </defs>

        {/* Shell */}
        <path d={MOUSE_SHELL} fill="url(#scarMouseShellGrad)" stroke="#3A4558" strokeWidth="1.6" />

        {/* Side grips */}
        <g clipPath="url(#scarMouseShellClip)" fill="none" stroke="#2A3446" strokeWidth="1.4">
          <path d="M22 92 L30 96 M21 102 L30 106 M21 112 L30 116 M22 122 L30 126" />
          <path d="M98 92 L90 96 M99 102 L90 106 M99 112 L90 116 M98 122 L90 126" />
        </g>

        {/* L / R button split + button seam */}
        <g fill="none" stroke="#2F3A4C" strokeWidth="1.3">
          <path d="M60 5 L60 70" />
          <path d="M25 70 C40 78 80 78 95 70" />
        </g>

        {/* Scroll wheel */}
        <rect x="55" y="22" width="10" height="24" rx="5" fill="#0A0D13" stroke="#46536A" strokeWidth="1.2" />
        <path d="M57 30 L63 30 M57 34 L63 34 M57 38 L63 38" stroke="#46536A" strokeWidth="0.9" />

        {/* Palm-rest LED zone: original geometric cyber emblem (hex core + chevrons) */}
        <g style={{ color: ledColor }}>
          {lit && (
            <g style={{ opacity: level }}>
              <g className={animClass}>
                <ellipse cx="60" cy="122" rx="30" ry="32" fill="url(#scarMouseGlowGrad)" />
              </g>
            </g>
          )}
          {/* unlit base */}
          <g fill="none" stroke="#2A3446" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
            <path d="M60 104 L72 111 L72 125 L60 132 L48 125 L48 111 Z" />
            <path d="M54 116 L60 112 L66 116 M54 121 L60 117 L66 121" />
            <path d="M44 102 L60 92 L76 102 M44 134 L60 144 L76 134" />
          </g>
          {/* lit overlay */}
          {lit && (
            <g style={{ opacity: level }}>
              <g
                className={animClass}
                fill="none"
                stroke={ledColor}
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
                style={{ filter: "drop-shadow(0 0 3px " + ledColor + ")" }}
              >
                <path d="M60 104 L72 111 L72 125 L60 132 L48 125 L48 111 Z" />
                <path d="M54 116 L60 112 L66 116 M54 121 L60 117 L66 121" />
                <path d="M44 102 L60 92 L76 102 M44 134 L60 144 L76 134" />
              </g>
            </g>
          )}
        </g>
      </svg>
    </div>
  );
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

  // Silent background refresh: no spinner, no overlapping requests, keep last good state on errors
  const silentInFlight = useRef(false);
  const refreshSilent = async () => {
    if (silentInFlight.current || document.visibilityState !== "visible") return;
    silentInFlight.current = true;
    try {
      const s = await invoke<RazerMouseStatus>("get_razer_mouse_status");
      setStatus(s);
    } catch {
      // transient HID read error: keep the last good state
    } finally {
      silentInFlight.current = false;
    }
  };

  useEffect(() => {
    refresh();
    // Keep battery/charging/connection state live (e.g. charging cable unplugged)
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshSilent();
    }, 5000);
    const onFocus = () => {
      void refreshSilent();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refreshSilent();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
            <div className="flex flex-wrap items-center gap-3">
            <MouseLogoPreview mode={rgbMode} color={rgbColor} brightness={brightness} />
            <div className="flex-1 min-w-[170px] space-y-3">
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
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
