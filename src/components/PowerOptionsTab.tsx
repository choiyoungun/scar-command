import { useEffect, useState, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, BatteryCharging, CheckCircle2, Cpu, Laptop, MonitorOff, RefreshCw, ShieldCheck, Wifi, Zap } from "lucide-react";
import { HardwareInfo, NetStabilizeApplyResult, NetStabilizeStatus, PowerOptionsSnapshot } from "../types";
import { useI18n } from "../i18n";

interface Props {
  hardware: HardwareInfo | null;
  onHud: (msg: string) => void;
}

const boostModes = [
  { val: 0, label: "Disabled", ko: "끄기", en: "Off" },
  { val: 1, label: "Enabled", ko: "표준", en: "Standard" },
  { val: 2, label: "Aggressive", ko: "최대 부스트", en: "Max Boost" },
  { val: 3, label: "Efficient Enabled", ko: "절전형", en: "Eco" },
  { val: 4, label: "Efficient Aggressive", ko: "균형 (추천)", en: "Balanced (Rec.)" },
];

const lidActions = [
  { val: 0, label: "Do Nothing" },
  { val: 1, label: "Sleep" },
  { val: 2, label: "Hibernate" },
  { val: 3, label: "Shut Down" },
];

const timeoutPresets = [0, 5, 10, 15, 30, 60];

const isCustomTimeout = (v: number | undefined) => v !== undefined && !timeoutPresets.includes(v);

const boostDesc: Record<number, { ko: string; en: string }> = {
  0: {
    ko: "Windows: 사용 안 함. 터보 부스트를 끕니다. 온도와 팬 소음이 가장 낮지만 성능이 떨어집니다.",
    en: "Windows: Disabled. Turns Turbo Boost off. Coolest and quietest, but lower performance.",
  },
  1: {
    ko: "Windows: 사용. 부하가 걸리면 표준 수준으로 클럭을 올립니다.",
    en: "Windows: Enabled. Standard boost: raises clocks moderately under load.",
  },
  2: {
    ko: "Windows: 적극적 (기본값). 부하가 걸리면 바로 최대 클럭까지 올려 성능이 가장 높지만 발열·소음이 큽니다.",
    en: "Windows: Aggressive (default). Jumps to max clocks under load for top performance, with higher heat and noise.",
  },
  3: {
    ko: "Windows: 효율적 사용. 배터리와 발열을 아끼면서 꼭 필요할 때만 약하게 부스트합니다.",
    en: "Windows: Efficient Enabled. Mild boost only when needed, saving battery and reducing heat.",
  },
  4: {
    ko: "Windows: 효율적 적극적. 성능은 최대한 유지하면서 불필요한 클럭 상승을 줄이는 균형 모드입니다. 게이밍 노트북에 추천합니다.",
    en: "Windows: Efficient Aggressive. Balanced: keeps most performance while limiting unnecessary clock spikes. Recommended for gaming laptops.",
  },
};

function CustomTimeoutInput({
  value,
  accent,
  ko,
  onApply,
}: {
  value: number | undefined;
  accent: "cyan" | "red";
  ko: boolean;
  onApply: (minutes: number) => void;
}) {
  const custom = isCustomTimeout(value);
  const [draft, setDraft] = useState<string>(custom && value !== undefined ? String(value) : "");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (custom && value !== undefined) setDraft(String(value));
  }, [custom, value]);

  const submit = () => {
    const raw = draft.trim();
    const n = Number(raw);
    if (raw === "" || !Number.isInteger(n) || n < 0 || n > 1440) {
      setError(true);
      return;
    }
    setError(false);
    onApply(n);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  };

  const accentBorder = accent === "cyan" ? "border-[#00E5FF]" : "border-[#FF1744]";
  const accentBg = accent === "cyan" ? "bg-[#00E5FF]/15" : "bg-[#FF1744]/15";

  return (
    <span className="inline-flex items-center gap-1 ml-1">
      <input
        type="number"
        inputMode="numeric"
        min={0}
        max={1440}
        step={1}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          if (error) setError(false);
        }}
        onKeyDown={onKeyDown}
        placeholder={ko ? "직접" : "Custom"}
        title={ko ? "0~1440분 직접 입력 (0 = 안 함)" : "Enter 0–1440 minutes (0 = Never)"}
        aria-label={ko ? "사용자 지정 시간(분)" : "Custom time in minutes"}
        className={
          "w-16 px-1.5 py-1 text-xs font-mono rounded-xs border bg-black/40 text-slate-100 outline-none placeholder:text-slate-500 " +
          (error ? "border-amber-400" : custom ? accentBorder + " " + accentBg : "border-white/15 focus:border-white/40")
        }
      />
      <span className="text-[10px] font-mono text-slate-500">{ko ? "분" : "min"}</span>
      <button
        type="button"
        onClick={submit}
        className={
          "px-2 py-1 text-[11px] font-bold rounded-xs border cursor-pointer " +
          (custom
            ? accentBorder + " " + accentBg + " text-white"
            : "bg-white/5 border-white/15 text-slate-300 hover:text-white hover:border-white/30")
        }
      >
        {ko ? "적용" : "Apply"}
      </button>
    </span>
  );
}

export function PowerOptionsTab({ hardware, onHud }: Props) {
  const { t, lang } = useI18n();
  const ko = lang === "ko";
  const [snap, setSnap] = useState<PowerOptionsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [netStatus, setNetStatus] = useState<NetStabilizeStatus | null>(null);
  const [netLoading, setNetLoading] = useState(false);
  const [netApplying, setNetApplying] = useState(false);

  const loadNetStatus = async () => {
    setNetLoading(true);
    try {
      setNetStatus(await invoke<NetStabilizeStatus>("get_net_stabilize_status"));
    } catch (e) {
      onHud(t("Stabilization Error: ") + String(e));
    } finally {
      setNetLoading(false);
    }
  };

  const applyNetAll = async (restoreFastStartup = false) => {
    setNetApplying(true);
    try {
      const res = await invoke<NetStabilizeApplyResult>("apply_net_stabilize", {
        req: {
          fast_startup: true,
          powercfg: true,
          wmi_power_mgmt: true,
          adapter_advanced: true,
          restore_fast_startup: restoreFastStartup,
        },
      });
      setNetStatus(res.status);
      onHud(t("Stabilization applied"));
    } catch (e) {
      onHud(t("Stabilization Error: ") + String(e));
    } finally {
      setNetApplying(false);
    }
  };

  const toggleFastStartup = async () => {
    setNetApplying(true);
    try {
      const restore = Boolean(netStatus?.fast_startup_disabled);
      const res = await invoke<NetStabilizeApplyResult>("apply_net_stabilize", {
        req: {
          fast_startup: true,
          powercfg: false,
          wmi_power_mgmt: false,
          adapter_advanced: false,
          restore_fast_startup: restore,
        },
      });
      setNetStatus(res.status);
      onHud(t("Fast Startup updated"));
    } catch (e) {
      onHud(t("Stabilization Error: ") + String(e));
    } finally {
      setNetApplying(false);
    }
  };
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
        <p className="text-[11px] text-slate-400 -mt-1">
          {ko
            ? "CPU 터보 부스트가 클럭을 얼마나 적극적으로 올릴지 정하는 설정입니다. 버튼에 마우스를 올리면 설명이 표시됩니다."
            : "Controls how aggressively CPU Turbo Boost raises clock speeds. Hover a button to see what each mode does."}
        </p>
        <div className={"grid gap-4 " + (isLaptop ? "grid-cols-2" : "grid-cols-1")}>
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-300">{t("Plugged In (AC)")}</div>
            <div className="flex flex-wrap gap-1.5">
              {boostModes.map((m) => (
                <button
                  key={m.val}
                  onClick={() => updateBoost(m.val, null)}
                  title={ko ? boostDesc[m.val].ko : boostDesc[m.val].en}
                  className={
                    "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                    (snap?.cpu_boost_ac === m.val
                      ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                      : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                  }
                >
                  {ko ? m.ko : m.en}
                </button>
              ))}
            </div>
            {snap && boostDesc[snap.cpu_boost_ac] && (
              <div className="text-[10px] text-slate-400 leading-snug">
                <span className="font-bold text-[#FF1744]">{(ko ? boostModes[snap.cpu_boost_ac]?.ko : boostModes[snap.cpu_boost_ac]?.en) ?? ""}</span>
                {" · "}
                {ko ? boostDesc[snap.cpu_boost_ac].ko : boostDesc[snap.cpu_boost_ac].en}
              </div>
            )}
          </div>

          {isLaptop && (
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-300">{t("On Battery (DC)")}</div>
              <div className="flex flex-wrap gap-1.5">
                {boostModes.map((m) => (
                  <button
                    key={m.val}
                    onClick={() => updateBoost(null, m.val)}
                    title={ko ? boostDesc[m.val].ko : boostDesc[m.val].en}
                    className={
                      "px-2.5 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                      (snap?.cpu_boost_dc === m.val
                        ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                        : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
                    }
                  >
                    {ko ? m.ko : m.en}
                  </button>
                ))}
              </div>
              {snap && boostDesc[snap.cpu_boost_dc] && (
                <div className="text-[10px] text-slate-400 leading-snug">
                  <span className="font-bold text-[#00E5FF]">{(ko ? boostModes[snap.cpu_boost_dc]?.ko : boostModes[snap.cpu_boost_dc]?.en) ?? ""}</span>
                  {" · "}
                  {ko ? boostDesc[snap.cpu_boost_dc].ko : boostDesc[snap.cpu_boost_dc].en}
                </div>
              )}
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
              {t("Screen Off")} · {t("Plugged In (AC)")} (
                <span className={isCustomTimeout(snap?.screen_off_ac_min) ? "text-[#00E5FF] underline decoration-dotted underline-offset-2" : ""}>
                  {fmtMin(snap?.screen_off_ac_min)}
                  {isCustomTimeout(snap?.screen_off_ac_min) ? (ko ? " · 직접 지정" : " · custom") : ""}
                </span>
              )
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
              <CustomTimeoutInput value={snap?.screen_off_ac_min} accent="cyan" ko={ko} onApply={(v) => updateTimeouts({ screenOffAcMin: v })} />
            </div>

            <div className="text-[11px] font-bold text-slate-300 pt-1">
              {t("Sleep")} · {t("Plugged In (AC)")} (
                <span className={isCustomTimeout(snap?.sleep_ac_min) ? "text-[#00E5FF] underline decoration-dotted underline-offset-2" : ""}>
                  {fmtMin(snap?.sleep_ac_min)}
                  {isCustomTimeout(snap?.sleep_ac_min) ? (ko ? " · 직접 지정" : " · custom") : ""}
                </span>
              )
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
              <CustomTimeoutInput value={snap?.sleep_ac_min} accent="red" ko={ko} onApply={(v) => updateTimeouts({ sleepAcMin: v })} />
            </div>
          </div>

          {isLaptop && (
            <div className="space-y-3">
              <div className="text-[11px] font-bold text-slate-300">
                {t("Screen Off")} · {t("On Battery (DC)")} (
                <span className={isCustomTimeout(snap?.screen_off_dc_min) ? "text-[#00E5FF] underline decoration-dotted underline-offset-2" : ""}>
                  {fmtMin(snap?.screen_off_dc_min)}
                  {isCustomTimeout(snap?.screen_off_dc_min) ? (ko ? " · 직접 지정" : " · custom") : ""}
                </span>
              )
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
                <CustomTimeoutInput value={snap?.screen_off_dc_min} accent="cyan" ko={ko} onApply={(v) => updateTimeouts({ screenOffDcMin: v })} />
              </div>

              <div className="text-[11px] font-bold text-slate-300 pt-1">
                {t("Sleep")} · {t("On Battery (DC)")} (
                <span className={isCustomTimeout(snap?.sleep_dc_min) ? "text-[#00E5FF] underline decoration-dotted underline-offset-2" : ""}>
                  {fmtMin(snap?.sleep_dc_min)}
                  {isCustomTimeout(snap?.sleep_dc_min) ? (ko ? " · 직접 지정" : " · custom") : ""}
                </span>
              )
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
                <CustomTimeoutInput value={snap?.sleep_dc_min} accent="red" ko={ko} onApply={(v) => updateTimeouts({ sleepDcMin: v })} />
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

      {/* Network & Bluetooth Stabilization (Shared Module) */}
      <div className="cyber-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-bold tracking-widest uppercase text-slate-300 flex items-center gap-2">
              <Wifi className="w-4 h-4 text-[#00E5FF]" />
              {t("Network & Bluetooth Stabilization")}
              {netStatus && (
                netStatus.all_optimized ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/35">
                    <CheckCircle2 className="w-3 h-3" />
                    {t("Stabilized")}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-amber-500/15 text-amber-300 border border-amber-500/35">
                    <AlertTriangle className="w-3 h-3" />
                    {t("Needs Tuning")}
                  </span>
                )
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              {t("Fixes Wi-Fi, Bluetooth, and 2.5GbE LAN drops or wake glitches by disabling Windows power-saving traps in one UAC prompt.")}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={loadNetStatus}
              disabled={netLoading || netApplying}
              className="px-3 py-1.5 rounded-xs bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={"w-3.5 h-3.5 " + (netLoading ? "animate-spin" : "")} />
              {netLoading ? t("Checking...") : t("Refresh")}
            </button>
            <button
              onClick={() => applyNetAll(false)}
              disabled={netApplying || netLoading}
              className="px-3.5 py-1.5 rounded-xs bg-[#00E5FF]/20 hover:bg-[#00E5FF]/30 border border-[#00E5FF]/50 text-xs font-black text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#00E5FF]" />
              {netApplying ? t("Applying...") : t("Apply All Stabilization")}
            </button>
          </div>
        </div>

        {netStatus && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* 1. Fast Startup */}
            <div className="p-3.5 rounded-xs bg-black/30 border border-white/10 flex items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-bold text-white">{t("Windows Fast Startup")}</div>
                <div className="text-[11px] font-mono text-slate-400">
                  HiberbootEnabled:{" "}
                  <strong className={netStatus.fast_startup_disabled ? "text-[#00E5FF]" : "text-amber-300"}>
                    {netStatus.fast_startup_disabled === null
                      ? t("Unknown")
                      : netStatus.fast_startup_disabled
                        ? t("Disabled (Recommended)")
                        : t("Enabled")}
                  </strong>
                </div>
              </div>
              <button
                onClick={toggleFastStartup}
                disabled={netApplying}
                className="px-2.5 py-1 rounded-xs bg-white/8 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-slate-200 cursor-pointer shrink-0 disabled:opacity-50"
              >
                {netStatus.fast_startup_disabled ? t("Re-enable") : t("Disable")}
              </button>
            </div>

            {/* 2. WMI MSPower_DeviceEnable */}
            <div className="p-3.5 rounded-xs bg-black/30 border border-white/10 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-white">{t("Device Power Management (WMI)")}</div>
                {netStatus.wmi_requires_admin ? (
                  <span className="text-[10px] font-mono text-slate-400">{t("Admin required to inspect")}</span>
                ) : (
                  <span
                    className={
                      "text-[11px] font-mono font-bold " +
                      (netStatus.wmi_disabled_count === netStatus.wmi_total_targets ? "text-[#00E5FF]" : "text-amber-300")
                    }
                  >
                    {t("{done}/{total} disabled", {
                      done: netStatus.wmi_disabled_count,
                      total: netStatus.wmi_total_targets,
                    })}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">{t("USB Root Hubs · Bluetooth · Wi-Fi · LAN")}</div>
            </div>

            {/* 3. powercfg AC & DC */}
            <div className="p-3.5 rounded-xs bg-black/30 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-white">{t("Windows Power Plan (AC & DC)")}</div>
              <div className="space-y-1.5">
                {netStatus.powercfg_items.map((item) => {
                  const label =
                    item.id === "pcie_aspm"
                      ? t("PCIe Link State Power Mgmt")
                      : item.id === "wifi_power"
                        ? t("Wireless Adapter Power Saving")
                        : t("USB Selective Suspend");
                  return (
                    <div key={item.id} className="flex items-center justify-between text-[11px]">
                      <span className="text-slate-300">{label}</span>
                      <span className={"font-mono font-bold " + (item.optimized ? "text-[#00E5FF]" : "text-amber-300")}>
                        {item.optimized ? t("Off / Max Perf") : t("Power Saving On")}
                        {item.ac_value !== null && item.dc_value !== null
                          ? ` (AC:${item.ac_value}/DC:${item.dc_value})`
                          : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 4. NIC Advanced Properties */}
            <div className="p-3.5 rounded-xs bg-black/30 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-white">{t("NIC Advanced Power Properties")}</div>
              <div className="text-[10px] text-slate-400">
                {t("Intel Wi-Fi (SMPS / U-APSD) · Realtek LAN (Green Ethernet / Power Saving / EEE)")}
              </div>
              {netStatus.adapter_props.length === 0 ? (
                <div className="text-[11px] text-slate-500">
                  {t("No matching Intel/Realtek power-saving properties detected")}
                </div>
              ) : (
                <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                  {netStatus.adapter_props.map((p) => (
                    <div key={p.adapter_name + ":" + p.keyword} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-slate-300 truncate" title={p.adapter_name}>
                        {p.keyword}
                      </span>
                      <span className={"font-mono font-bold shrink-0 " + (p.optimized ? "text-[#00E5FF]" : "text-amber-300")}>
                        {p.current_value} → {p.target_value}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
