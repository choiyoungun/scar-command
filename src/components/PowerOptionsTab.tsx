import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { BatteryCharging, Cpu, Laptop, MonitorOff, RefreshCw, Zap } from "lucide-react";
import { HardwareInfo, PowerOptionsSnapshot } from "../types";
import { useI18n } from "../i18n";

interface Props {
  hardware: HardwareInfo | null;
  onHud: (msg: string) => void;
}

const boostModes = [
  { val: 0, label: "Disabled" },
  { val: 1, label: "Enabled" },
  { val: 2, label: "Aggressive" },
  { val: 3, label: "Efficient Enabled" },
  { val: 4, label: "Efficient Aggressive" },
];

const lidActions = [
  { val: 0, label: "Do Nothing" },
  { val: 1, label: "Sleep" },
  { val: 2, label: "Hibernate" },
  { val: 3, label: "Shut Down" },
];

const timeoutPresets = [0, 5, 10, 15, 30, 60];

export function PowerOptionsTab({ hardware, onHud }: Props) {
  const { t } = useI18n();
  const [snap, setSnap] = useState<PowerOptionsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const isLaptop = hardware?.device_kind !== "desktop";

  const refresh = async () => {
    setLoading(true);
    try {
      const data = await invoke<PowerOptionsSnapshot>("get_power_options");
      setSnap(data);
    } catch (e) {
      onHud(t("Power Options Error: ") + String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const switchPlan = async (guid: string, name: string) => {
    try {
      const next = await invoke<PowerOptionsSnapshot>("set_power_plan", { guid });
      setSnap(next);
      onHud(t("Power Plan switched → {name}", { name }));
    } catch (e) {
      onHud(t("Power Options Error: ") + String(e));
    }
  };

  const updateBoost = async (ac: number | null, dc: number | null) => {
    try {
      const next = await invoke<PowerOptionsSnapshot>("set_cpu_boost_mode", { ac, dc });
      setSnap(next);
      onHud(t("CPU Turbo Boost updated"));
    } catch (e) {
      onHud(t("Power Options Error: ") + String(e));
    }
  };

  const updateTimeouts = async (patch: {
    screenOffAcMin?: number;
    screenOffDcMin?: number;
    sleepAcMin?: number;
    sleepDcMin?: number;
  }) => {
    try {
      const next = await invoke<PowerOptionsSnapshot>("set_power_timeouts", {
        screenOffAcMin: patch.screenOffAcMin ?? null,
        screenOffDcMin: patch.screenOffDcMin ?? null,
        sleepAcMin: patch.sleepAcMin ?? null,
        sleepDcMin: patch.sleepDcMin ?? null,
      });
      setSnap(next);
      onHud(t("Power timeouts updated"));
    } catch (e) {
      onHud(t("Power Options Error: ") + String(e));
    }
  };

  const updateLid = async (ac: number | null, dc: number | null) => {
    try {
      const next = await invoke<PowerOptionsSnapshot>("set_lid_action", { ac, dc });
      setSnap(next);
      onHud(t("Lid close action updated"));
    } catch (e) {
      onHud(t("Power Options Error: ") + String(e));
    }
  };

  const fmtMin = (m: number | undefined) => (m === 0 ? t("Never") : String(m ?? 0) + "m");

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black tracking-wider uppercase text-white flex items-center gap-2">
            <Zap className="w-5 h-5 text-[#00E5FF]" />
            {t("Windows Power Options")}
          </h2>
          <p className="text-xs text-slate-400">
            {t("Vendor-neutral power plan, CPU Turbo Boost, display/sleep timers, and lid actions")}
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-xs border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={"w-3.5 h-3.5 " + (loading ? "animate-spin" : "")} />
          {t("Refresh")}
        </button>
      </div>

      {/* Windows Power Plans */}
      <div className="cyber-card p-4 space-y-3">
        <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
          <BatteryCharging className="w-4 h-4 text-[#00E5FF]" />
          {t("Windows Power Plans")}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {(snap?.plans ?? []).map((p) => (
            <button
              key={p.guid}
              onClick={() => switchPlan(p.guid, p.name)}
              className={
                "p-3 text-left rounded-xs border transition-all cursor-pointer " +
                (p.active
                  ? "border-[#00E5FF] bg-[#00E5FF]/15 text-white shadow-[0_0_16px_rgba(0,229,255,0.2)]"
                  : "border-white/10 bg-white/5 text-slate-300 hover:border-white/25")
              }
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold">{p.name}</span>
                {p.active && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold rounded-xs bg-[#00E5FF]/20 text-[#00E5FF]">
                    {t("ACTIVE")}
                  </span>
                )}
              </div>
              <div className="text-[10px] font-mono text-slate-500 mt-1">{p.guid}</div>
            </button>
          ))}
        </div>
      </div>

      {/* CPU Processor Performance Boost Mode */}
      <div className="cyber-card p-4 space-y-3">
        <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-[#FF1744]" />
          {t("CPU Processor Performance Boost Mode")}
        </div>
        <div className={"grid gap-4 " + (isLaptop ? "grid-cols-2" : "grid-cols-1")}>
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-300">{t("Plugged In (AC)")}</div>
            <div className="flex flex-wrap gap-1.5">
              {boostModes.map((m) => (
                <button
                  key={m.val}
                  onClick={() => updateBoost(m.val, null)}
                  className={
                    "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                    (snap?.cpu_boost_ac === m.val
                      ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                      : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                  }
                >
                  {t(m.label)}
                </button>
              ))}
            </div>
          </div>

          {isLaptop && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-300">{t("On Battery (DC)")}</div>
              <div className="flex flex-wrap gap-1.5">
                {boostModes.map((m) => (
                  <button
                    key={m.val}
                    onClick={() => updateBoost(null, m.val)}
                    className={
                      "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                      (snap?.cpu_boost_dc === m.val
                        ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                        : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                    }
                  >
                    {t(m.label)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Screen Off & Sleep Timeouts */}
      <div className="cyber-card p-4 space-y-4">
        <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
          <MonitorOff className="w-4 h-4 text-[#00E5FF]" />
          {t("Screen Off & Sleep Timers")}
        </div>
        <div className={"grid gap-4 " + (isLaptop ? "grid-cols-2" : "grid-cols-1")}>
          <div className="space-y-3">
            <div className="text-[11px] font-bold text-slate-300">
              {t("Screen Off")} · {t("Plugged In (AC)")} ({fmtMin(snap?.screen_off_ac_min)})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {timeoutPresets.map((m) => (
                <button
                  key={m}
                  onClick={() => updateTimeouts({ screenOffAcMin: m })}
                  className={
                    "px-2.5 py-1 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                    (snap?.screen_off_ac_min === m
                      ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {m === 0 ? t("Never") : String(m) + "m"}
                </button>
              ))}
            </div>

            <div className="text-[11px] font-bold text-slate-300 pt-1">
              {t("Sleep")} · {t("Plugged In (AC)")} ({fmtMin(snap?.sleep_ac_min)})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {timeoutPresets.map((m) => (
                <button
                  key={m}
                  onClick={() => updateTimeouts({ sleepAcMin: m })}
                  className={
                    "px-2.5 py-1 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                    (snap?.sleep_ac_min === m
                      ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {m === 0 ? t("Never") : String(m) + "m"}
                </button>
              ))}
            </div>
          </div>

          {isLaptop && (
            <div className="space-y-3">
              <div className="text-[11px] font-bold text-slate-300">
                {t("Screen Off")} · {t("On Battery (DC)")} ({fmtMin(snap?.screen_off_dc_min)})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {timeoutPresets.map((m) => (
                  <button
                    key={m}
                    onClick={() => updateTimeouts({ screenOffDcMin: m })}
                    className={
                      "px-2.5 py-1 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                      (snap?.screen_off_dc_min === m
                        ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                        : "bg-white/5 border-white/10 text-slate-400")
                    }
                  >
                    {m === 0 ? t("Never") : String(m) + "m"}
                  </button>
                ))}
              </div>

              <div className="text-[11px] font-bold text-slate-300 pt-1">
                {t("Sleep")} · {t("On Battery (DC)")} ({fmtMin(snap?.sleep_dc_min)})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {timeoutPresets.map((m) => (
                  <button
                    key={m}
                    onClick={() => updateTimeouts({ sleepDcMin: m })}
                    className={
                      "px-2.5 py-1 text-xs font-mono font-bold rounded-xs border cursor-pointer " +
                      (snap?.sleep_dc_min === m
                        ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                        : "bg-white/5 border-white/10 text-slate-400")
                    }
                  >
                    {m === 0 ? t("Never") : String(m) + "m"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Laptop-only Lid Close Action */}
      {isLaptop && (
        <div className="cyber-card p-4 space-y-3">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
            <Laptop className="w-4 h-4 text-[#FF1744]" />
            {t("Lid Close Action")}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-300">{t("Plugged In (AC)")}</div>
              <div className="flex flex-wrap gap-1.5">
                {lidActions.map((a) => (
                  <button
                    key={a.val}
                    onClick={() => updateLid(a.val, null)}
                    className={
                      "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                      (snap?.lid_action_ac === a.val
                        ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                        : "bg-white/5 border-white/10 text-slate-400")
                    }
                  >
                    {t(a.label)}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-300">{t("On Battery (DC)")}</div>
              <div className="flex flex-wrap gap-1.5">
                {lidActions.map((a) => (
                  <button
                    key={a.val}
                    onClick={() => updateLid(null, a.val)}
                    className={
                      "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                      (snap?.lid_action_dc === a.val
                        ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                        : "bg-white/5 border-white/10 text-slate-400")
                    }
                  >
                    {t(a.label)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
