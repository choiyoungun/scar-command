import { BatteryCharging, Monitor, Zap } from "lucide-react";
import { AppConfig, DisplayInfo, HardwareInfo, SystemTelemetry } from "../types";
import { ModeGlyph } from "./Emblem";
import { useI18n } from "../i18n";
import { Gauge } from "./Gauge";

interface Props {
  config: AppConfig;
  hardware?: HardwareInfo | null;
  telemetry: SystemTelemetry | null;
  displayInfo: DisplayInfo | null;
  onPerfMode: (mode: number) => void;
  onGpuMode: (mode: "eco" | "standard" | "ultimate") => void;
  onBatteryLimit: (pct: number) => void;
  onRefreshRate: (hz: number) => void;
  onOverdrive: (enable: boolean) => void;
}

const perfModes = [
  { id: 2, name: "SILENT", ko: "Quiet · Battery", desc: "Quiet fans for library & work", icon: "silent", color: "cyan" },
  { id: 0, name: "BALANCED", ko: "Balanced · Standard", desc: "Balance of performance and thermals", icon: "balanced", color: "slate" },
  { id: 1, name: "TURBO", ko: "Turbo · Max power", desc: "Full GPU power + max fans", icon: "turbo", color: "crimson" },
];

export function DashboardTab({
  config,
  hardware,
  telemetry,
  displayInfo,
  onPerfMode,
  onGpuMode,
  onBatteryLimit,
  onRefreshRate,
  onOverdrive,
}: Props) {
  const { t } = useI18n();
  const gpu = telemetry?.gpu;
  const acpi = telemetry?.acpi;
  const currentPerf = config.performance_mode;

  return (
    <div className="space-y-5">
      {/* Performance Mode Selector */}
      <div>
        <div className="text-xs font-bold tracking-[0.18em] uppercase text-slate-400 mb-2.5 flex items-center gap-2">
          <Zap className="w-3.5 h-3.5 text-[#FF1744]" /> {t("Performance Profile")}
        </div>
        <div className="grid grid-cols-3 gap-3.5">
          {perfModes.map((m) => {
            const active = currentPerf === m.id;
            return (
              <button
                key={m.id}
                onClick={() => onPerfMode(m.id)}
                className={
                  "cyber-card p-4 text-left transition-all cursor-pointer group " +
                  (active
                    ? m.id === 1
                      ? "cyber-card-crimson bg-[#FF1744]/15"
                      : "cyber-card-cyan bg-[#00E5FF]/10"
                    : "hover:border-white/25")
                }
              >
                <div className="flex items-center justify-between mb-2">
                  <ModeGlyph
                    kind={m.icon as "silent" | "balanced" | "turbo"}
                    className={
                      "w-6 h-6 " +
                      (active
                        ? m.id === 1
                          ? "text-[#FF1744]"
                          : "text-[#00E5FF]"
                        : "text-slate-500 group-hover:text-slate-300")
                    }
                  />
                  {active && (
                    <span className="text-[10px] font-black tracking-widest uppercase px-2 py-0.5 bg-white/10 text-white rounded-xs">
                      {t("ACTIVE")}
                    </span>
                  )}
                </div>
                <div className="text-lg font-black tracking-wider text-white">{t(m.name)}</div>
                <div className="text-xs font-semibold text-slate-300 mt-0.5">{t(m.ko)}</div>
                <div className="text-[11px] text-slate-500 mt-1">{t(m.desc)}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Telemetry Gauges */}
      <div className="grid grid-cols-4 gap-3.5">
        <Gauge
          label={t("CPU Load")}
          value={telemetry?.cpu_usage_pct ?? 0}
          max={100}
          unit="%"
          sublabel={
            acpi && acpi.cpu_temp > 0
              ? `${acpi.cpu_temp}°C · RAM ${telemetry?.ram_used_gb.toFixed(1)}/${telemetry?.ram_total_gb.toFixed(0)}G`
              : `RAM ${telemetry?.ram_used_gb.toFixed(1) ?? "0"}/${telemetry?.ram_total_gb.toFixed(0) ?? "0"} GB`
          }
          accent="cyan"
        />
        <Gauge
          label={gpu?.name ? gpu.name.replace("NVIDIA", "").replace("GeForce", "").replace("Laptop GPU", "").trim() : hardware?.gpu ?? "GPU"}
          value={gpu?.temp_c ?? (acpi && acpi.gpu_temp_acpi > 0 ? acpi.gpu_temp_acpi : 0)}
          max={95}
          unit="°C"
          sublabel={
            gpu
              ? `${gpu.load_pct.toFixed(0)}% · ${gpu.power_w.toFixed(0)}W · ${(gpu.vram_used_mb / 1024).toFixed(1)}G`
              : t("iGPU / Eco Standby")
          }
          accent="crimson"
        />
        <Gauge
          label={t("CPU Fan")}
          value={acpi && acpi.cpu_fan_rpm >= 0 ? acpi.cpu_fan_rpm : 0}
          max={6500}
          unit="RPM"
          sublabel={t("CPU cooler")}
          accent="cyan"
        />
        <Gauge
          label={t("GPU Fan")}
          value={acpi && acpi.gpu_fan_rpm >= 0 ? acpi.gpu_fan_rpm : 0}
          max={6500}
          unit="RPM"
          sublabel={t("GPU cooler")}
          accent="amber"
        />
      </div>

      {/* Bottom Hardware Controls */}
      <div className="grid grid-cols-3 gap-3.5">
        {/* GPU MUX Mode */}
        <div className="cyber-card p-4 space-y-3">
          <div className="text-xs font-bold tracking-[0.14em] uppercase text-slate-400">{t("GPU MUX Mode")}</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(["eco", "standard", "ultimate"] as const).map((g) => {
              const isSelected =
                (g === "eco" && acpi?.gpu_eco) ||
                (g === "ultimate" && acpi?.gpu_mux_ultimate) ||
                (g === "standard" && !acpi?.gpu_eco && !acpi?.gpu_mux_ultimate);
              return (
                <button
                  key={g}
                  onClick={() => onGpuMode(g)}
                  className={
                    "py-2 text-xs font-bold uppercase tracking-wider rounded-xs border transition-all cursor-pointer " +
                    (isSelected
                      ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                      : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                  }
                >
                  {g}
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-slate-500">
            {t("Switching to Ultimate MUX requires a reboot.")}
          </div>
        </div>

        {/* Display Refresh & Overdrive */}
        <div className="cyber-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold tracking-[0.14em] uppercase text-slate-400 flex items-center gap-1.5">
              <Monitor className="w-3.5 h-3.5 text-[#00E5FF]" /> {t("Display")}
            </span>
            <span className="text-[11px] font-mono text-[#00E5FF]">
              {displayInfo ? `${displayInfo.width}×${displayInfo.height} @ ${displayInfo.current_hz}Hz` : "..."}
            </span>
          </div>
          <div className="flex gap-2">
            {(displayInfo?.supported_hz.length ? displayInfo.supported_hz : [60, 240]).map((hz) => (
              <button
                key={hz}
                onClick={() => onRefreshRate(hz)}
                className={
                  "flex-1 py-1.5 text-xs font-bold rounded-xs border cursor-pointer transition-all " +
                  (displayInfo?.current_hz === hz
                    ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                    : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                }
              >
                {hz}Hz
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
            <span>{t("Panel Overdrive (3ms)")}</span>
            <input
              type="checkbox"
              checked={config.panel_overdrive}
              onChange={(e) => onOverdrive(e.target.checked)}
              className="w-4 h-4 accent-[#00E5FF]"
            />
          </label>
        </div>

        {/* Battery Charge Limit */}
        <div className="cyber-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold tracking-[0.14em] uppercase text-slate-400 flex items-center gap-1.5">
              <BatteryCharging className="w-3.5 h-3.5 text-emerald-400" /> {t("Battery Limit")}
            </span>
            <span className="text-sm font-black font-mono text-white">{config.battery_limit}%</span>
          </div>
          <input
            type="range"
            min={60}
            max={100}
            step={5}
            value={config.battery_limit}
            onChange={(e) => onBatteryLimit(Number(e.target.value))}
            className="w-full cursor-pointer"
          />
          <div className="flex justify-between text-[10px] text-slate-500 font-mono">
            <span>{t("60% (max lifespan)")}</span>
            <span>{t("80% (recommended)")}</span>
            <span>100%</span>
          </div>
        </div>
      </div>
    </div>
  );
}
