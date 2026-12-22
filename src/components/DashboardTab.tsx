import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BatteryCharging, Cpu, Monitor, Zap } from "lucide-react";
import { AppConfig, BatteryLimitStatus, DisplayInfo, HardwareInfo, SystemTelemetry } from "../types";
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
  const caps = hardware?.capabilities;
  const isDesktop = caps?.device_kind === "desktop";
  const showPerf = caps ? caps.performance_profiles : true;
  const showMux = caps ? caps.mux_switch : true;
  const showBattery = caps ? caps.battery_limit : true;
  const showFans = caps ? caps.atkacpi : true;
  const [limitStatus, setLimitStatus] = useState<BatteryLimitStatus | null>(null);

  useEffect(() => {
    if (!showBattery) return;
    let disposed = false;
    const refresh = () => {
      // Stay idle while minimized or in the tray.
      if (document.documentElement.classList.contains("app-paused")) return;
      invoke<BatteryLimitStatus>("get_battery_limit_status")
        .then((s) => {
          if (!disposed) setLimitStatus(s);
        })
        .catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  }, [showBattery, config.battery_limit]);

  const ramPct =
    telemetry && telemetry.ram_total_gb > 0
      ? (telemetry.ram_used_gb / telemetry.ram_total_gb) * 100
      : 0;
  const vramPct =
    gpu && gpu.vram_total_mb > 0 ? (gpu.vram_used_mb / gpu.vram_total_mb) * 100 : 0;

  return (
    <div className="space-y-5">
      {/* Performance Mode Selector (Laptop ATKACPI) */}
      {showPerf && (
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
      )}

      {/* Desktop Motherboard & BIOS Summary Card */}
      {isDesktop && hardware && (
        <div className="grid grid-cols-2 gap-3.5">
          <div className="cyber-card cyber-card-cyan p-4 space-y-2">
            <div className="text-xs font-bold tracking-[0.16em] uppercase text-[#00E5FF] flex items-center gap-2">
              <Cpu className="w-3.5 h-3.5" /> {t("Motherboard & BIOS")}
            </div>
            <div className="text-base font-black text-white font-mono">
              {hardware.board_product || hardware.model}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 font-mono">
              <span>{hardware.board_vendor || hardware.manufacturer}</span>
              <span>·</span>
              <span>BIOS {hardware.bios_version || "-"}</span>
            </div>
          </div>

          <div className="cyber-card cyber-card-crimson p-4 space-y-2">
            <div className="text-xs font-bold tracking-[0.16em] uppercase text-[#FF1744] flex items-center gap-2">
              <Zap className="w-3.5 h-3.5" /> {t("GPU Telemetry")}
            </div>
            <div className="text-base font-black text-white font-mono">
              {gpu ? gpu.name : hardware.gpu ?? t("Integrated / Standby")}
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300 font-mono">
              {gpu ? (
                <>
                  <span>{gpu.temp_c.toFixed(0)}°C</span>
                  <span>·</span>
                  <span>{gpu.load_pct.toFixed(0)}%</span>
                  <span>·</span>
                  <span>{gpu.power_w.toFixed(0)}W</span>
                  <span>·</span>
                  <span>
                    {(gpu.vram_used_mb / 1024).toFixed(1)}/{(gpu.vram_total_mb / 1024).toFixed(0)} GB
                  </span>
                </>
              ) : (
                <span className="text-slate-500">{t("No active NVIDIA telemetry")}</span>
              )}
            </div>
          </div>
        </div>
      )}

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
              : `RAM ${telemetry?.ram_used_gb.toFixed(1) ?? 0}/${telemetry?.ram_total_gb.toFixed(0) ?? 0}G`
          }
          accent="cyan"
        />
        <Gauge
          label={
            gpu?.name
              ? gpu.name.replace("NVIDIA", "").replace("GeForce", "").replace("Laptop GPU", "").trim()
              : hardware?.gpu ?? "GPU"
          }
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
        {showFans ? (
          <>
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
          </>
        ) : (
          <>
            <Gauge
              label={t("Memory")}
              value={ramPct}
              max={100}
              unit="%"
              sublabel={`${telemetry?.ram_used_gb.toFixed(1) ?? 0} / ${telemetry?.ram_total_gb.toFixed(0) ?? 0} GB`}
              accent="cyan"
            />
            <Gauge
              label="VRAM"
              value={vramPct}
              max={100}
              unit="%"
              sublabel={
                gpu
                  ? `${(gpu.vram_used_mb / 1024).toFixed(1)} / ${(gpu.vram_total_mb / 1024).toFixed(0)} GB`
                  : "-"
              }
              accent="amber"
            />
          </>
        )}
      </div>

      {/* Bottom Hardware Controls */}
      <div className={"grid gap-3.5 " + (showMux && showBattery ? "grid-cols-3" : "grid-cols-1")}>
        {/* GPU MUX Mode (Laptop ATKACPI only) */}
        {showMux && (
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
        )}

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
          {showFans && (
            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
              <span>{t("Panel Overdrive (3ms)")}</span>
              <input
                type="checkbox"
                checked={config.panel_overdrive}
                onChange={(e) => onOverdrive(e.target.checked)}
                className="w-4 h-4 accent-[#00E5FF]"
              />
            </label>
          )}
        </div>

        {/* Battery Charge Limit (Laptop ATKACPI only) */}
        {showBattery && (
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
            {limitStatus?.error ? (
              <p className="text-[11px] text-[#FF1744]">
                {t("Limit not applied: ")}
                {limitStatus.error}
              </p>
            ) : limitStatus?.over_limit ? (
              <p className="text-[11px] text-amber-400">
                {t("Still charging above the limit ({pct}%)", { pct: String(limitStatus.percent ?? "--") })}
              </p>
            ) : limitStatus?.applied ? (
              <p className="text-[11px] text-emerald-400">{t("Limit accepted by firmware")}</p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
