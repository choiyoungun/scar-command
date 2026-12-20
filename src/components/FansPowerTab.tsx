import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bookmark, Fan, Flame, RotateCcw, Save, X } from "lucide-react";
import { AppConfig, FanCurve } from "../types";
import { useI18n } from "../i18n";

interface Props {
  config: AppConfig;
  onApplyFanCurve: (isGpu: boolean, curve: FanCurve) => void;
  onApplyPower: (pl1: number, pl2: number, gpuBoost: number, gpuTemp: number) => void;
}

// Custom power-limit state persisted locally (component-only; no shared files touched).
const CUSTOM_POWER_KEY = "scar-command.customPowerLimits";

interface CustomPowerState {
  active: boolean;
  mode: number;
  pl1: number;
  pl2: number;
  boost: number;
  temp: number;
}

function readCustomPower(): CustomPowerState | null {
  try {
    const raw = localStorage.getItem(CUSTOM_POWER_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<CustomPowerState>;
    if (!v || v.active !== true) return null;
    return {
      active: true,
      mode: typeof v.mode === "number" ? v.mode : 0,
      pl1: Number(v.pl1 ?? 0),
      pl2: Number(v.pl2 ?? 0),
      boost: Number(v.boost ?? 0),
      temp: Number(v.temp ?? 0),
    };
  } catch {
    return null;
  }
}

function writeCustomPower(s: CustomPowerState | null) {
  try {
    if (s) localStorage.setItem(CUSTOM_POWER_KEY, JSON.stringify(s));
    else localStorage.removeItem(CUSTOM_POWER_KEY);
  } catch {
    /* storage unavailable — fall back to in-memory state */
  }
}

// Power limit profiles (built-in presets + user-saved), persisted in localStorage.
const POWER_PROFILES_KEY = "scar-command.powerLimitProfiles";

interface PowerProfileValues {
  pl1: number;
  pl2: number;
  boost: number;
  temp: number;
}

interface SavedPowerProfile extends PowerProfileValues {
  id: string;
  name: string;
}

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const clampProfile = (v: Partial<PowerProfileValues>): PowerProfileValues => {
  const boost = clampInt(v.boost, 5, 25, 25);
  return {
    pl1: clampInt(v.pl1, 15, 135, 80),
    pl2: clampInt(v.pl2, 15, 150, 115),
    boost: Math.min(25, Math.max(5, Math.round(boost / 5) * 5)),
    temp: clampInt(v.temp, 75, 87, 87),
  };
};

const BUILTIN_PROFILES: (PowerProfileValues & { id: string; ko: string; en: string })[] = [
  { id: "builtin-cool", ko: "저발열", en: "Cool", pl1: 45, pl2: 65, boost: 10, temp: 80 },
  { id: "builtin-balanced", ko: "밸런스", en: "Balanced", pl1: 80, pl2: 115, boost: 25, temp: 87 },
  { id: "builtin-max", ko: "최대 성능", en: "Max", pl1: 135, pl2: 150, boost: 25, temp: 87 },
];

function readSavedProfiles(): SavedPowerProfile[] {
  try {
    const raw = localStorage.getItem(POWER_PROFILES_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr
      .filter((p) => p && typeof p.name === "string" && p.name.trim())
      .map((p, i) => ({
        id: typeof p.id === "string" ? p.id : "saved-" + i,
        name: String(p.name).trim().slice(0, 24),
        ...clampProfile(p),
      }));
  } catch {
    return [];
  }
}

function writeSavedProfiles(list: SavedPowerProfile[]) {
  try {
    localStorage.setItem(POWER_PROFILES_KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable */
  }
}

const sameValues = (a: PowerProfileValues, b: PowerProfileValues) =>
  a.pl1 === b.pl1 && a.pl2 === b.pl2 && a.boost === b.boost && a.temp === b.temp;

// 0 = Balanced, 1 = Turbo, 2 = Silent (ATKACPI DEV_PERFORMANCE_MODE)
const normalizeMode = (m: number) => (m === 1 || m === 2 ? m : 0);

export function FansPowerTab({ config, onApplyFanCurve, onApplyPower }: Props) {
  const { t, lang } = useI18n();
  const ko = lang === "ko";
  const [target, setTarget] = useState<"cpu" | "gpu">("cpu");
  const [cpuCurve, setCpuCurve] = useState<FanCurve>(config.cpu_fan_curve);
  const [gpuCurve, setGpuCurve] = useState<FanCurve>(config.gpu_fan_curve);
  const [pl1, setPl1] = useState(config.cpu_pl1);
  const [pl2, setPl2] = useState(config.cpu_pl2);
  const [gpuBoost, setGpuBoost] = useState(config.gpu_dynamic_boost);
  const [gpuTemp, setGpuTemp] = useState(config.gpu_temp_target);

  const [customActive, setCustomActive] = useState<boolean>(() => {
    const s = readCustomPower();
    if (!s) return false;
    if (s.mode !== normalizeMode(config.performance_mode)) {
      writeCustomPower(null);
      return false;
    }
    return true;
  });
  const [resetting, setResetting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedProfiles, setSavedProfiles] = useState<SavedPowerProfile[]>(() => readSavedProfiles());
  const [selectedProfile, setSelectedProfile] = useState<string | null>(null);
  const [loadedProfileName, setLoadedProfileName] = useState<string | null>(null);
  const [profileNameInput, setProfileNameInput] = useState("");

  // If the thermal profile changed elsewhere (dashboard / Keystone), firmware restored stock limits.
  useEffect(() => {
    const s = readCustomPower();
    if (s && s.mode !== normalizeMode(config.performance_mode)) {
      writeCustomPower(null);
      setCustomActive(false);
    }
  }, [config.performance_mode]);

  useEffect(() => {
    const sync = async () => {
      const s = readCustomPower();
      if (!s) {
        setCustomActive(false);
        return;
      }
      try {
        const cfg = await invoke<AppConfig>("get_config");
        if (s.mode !== normalizeMode(cfg.performance_mode)) {
          writeCustomPower(null);
          setCustomActive(false);
        } else {
          setCustomActive(true);
        }
      } catch {
        /* keep current state */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(null), 6000);
    return () => window.clearTimeout(id);
  }, [status]);

  const profileName = (m: number) =>
    m === 1 ? (ko ? "터보" : "Turbo") : m === 2 ? (ko ? "저소음" : "Silent") : ko ? "밸런스" : "Balanced";

  const handleApplyPower = async () => {
    const before = { pl1: config.cpu_pl1, pl2: config.cpu_pl2, boost: config.gpu_dynamic_boost, temp: config.gpu_temp_target };
    try {
      await Promise.resolve(onApplyPower(pl1, pl2, gpuBoost, gpuTemp));
    } catch {
      return;
    }
    // App swallows apply errors; confirm via saved config that the values were actually stored.
    let applied = true;
    let mode = normalizeMode(config.performance_mode);
    try {
      const cfg = await invoke<AppConfig>("get_config");
      mode = normalizeMode(cfg.performance_mode);
      const matches = cfg.cpu_pl1 === pl1 && cfg.cpu_pl2 === pl2 && cfg.gpu_dynamic_boost === gpuBoost && cfg.gpu_temp_target === gpuTemp;
      const changed =
        before.pl1 !== cfg.cpu_pl1 || before.pl2 !== cfg.cpu_pl2 || before.boost !== cfg.gpu_dynamic_boost || before.temp !== cfg.gpu_temp_target;
      applied = matches && (changed || customActive || readCustomPower() !== null || (before.pl1 === pl1 && before.pl2 === pl2 && before.boost === gpuBoost && before.temp === gpuTemp));
    } catch {
      /* assume applied */
    }
    if (applied) {
      writeCustomPower({ active: true, mode, pl1, pl2, boost: gpuBoost, temp: gpuTemp });
      setCustomActive(true);
      setStatus(null);
    }
  };

  const currentValues: PowerProfileValues = { pl1, pl2, boost: gpuBoost, temp: gpuTemp };

  const loadProfile = (id: string, name: string, v: PowerProfileValues) => {
    const c = clampProfile(v);
    setPl1(c.pl1);
    setPl2(c.pl2);
    setGpuBoost(c.boost);
    setGpuTemp(c.temp);
    setSelectedProfile(id);
    setLoadedProfileName(name);
  };

  const saveProfile = () => {
    const name = profileNameInput.trim().slice(0, 24);
    if (!name) return;
    const existing = savedProfiles.find((p) => p.name === name);
    const next = existing
      ? savedProfiles.map((p) => (p.id === existing.id ? { ...p, ...clampProfile(currentValues) } : p))
      : [...savedProfiles, { id: "saved-" + Date.now(), name, ...clampProfile(currentValues) }];
    setSavedProfiles(next);
    writeSavedProfiles(next);
    setProfileNameInput("");
    const saved = next.find((p) => p.name === name);
    if (saved) setSelectedProfile(saved.id);
    setLoadedProfileName(null);
  };

  const deleteProfile = (id: string) => {
    const next = savedProfiles.filter((p) => p.id !== id);
    setSavedProfiles(next);
    writeSavedProfiles(next);
    if (selectedProfile === id) setSelectedProfile(null);
  };

  // Highlight follows the sliders: if the user tweaks values, the chip un-highlights unless it still matches.
  const selectedMatches = (() => {
    if (!selectedProfile) return false;
    const b = BUILTIN_PROFILES.find((p) => p.id === selectedProfile);
    const u = savedProfiles.find((p) => p.id === selectedProfile);
    const p = b ?? u;
    return !!p && sameValues(clampProfile(p), currentValues);
  })();

  const handleResetPower = async () => {
    setResetting(true);
    try {
      let mode = normalizeMode(config.performance_mode);
      try {
        const cfg = await invoke<AppConfig>("get_config");
        mode = normalizeMode(cfg.performance_mode);
      } catch {
        /* use prop value */
      }
      // Re-applying the active thermal profile restores firmware stock PL1/PL2/Dynamic Boost/GPU temp target.
      await invoke("set_performance_mode", { mode });
      writeCustomPower(null);
      setCustomActive(false);
      setSelectedProfile(null);
      setLoadedProfileName(null);
      setStatus({
        ok: true,
        text: ko
          ? `적용 해제됨 — ${profileName(mode)} 프로필의 기본 전력 제한으로 복원했습니다.`
          : `Reset — restored stock power limits for the ${profileName(mode)} profile.`,
      });
    } catch (e) {
      setStatus({ ok: false, text: (ko ? "적용 해제 실패: " : "Reset failed: ") + String(e) });
    } finally {
      setResetting(false);
    }
  };

  const curve = target === "cpu" ? cpuCurve : gpuCurve;
  const setCurve = target === "cpu" ? setCpuCurve : setGpuCurve;

  const updateSpeed = (idx: number, val: number) => {
    const speeds = [...curve.speeds];
    speeds[idx] = val;
    setCurve({ ...curve, speeds });
  };

  const pts = curve.temps
    .map((t, i) => {
      const x = ((t - 30) / 70) * 460 + 20;
      const y = 160 - (curve.speeds[i] / 100) * 140;
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div className="grid grid-cols-5 gap-4">
      {/* Fan Curve Editor */}
      <div className="col-span-3 cyber-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Fan className="w-4 h-4 text-[#00E5FF]" />
            <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("Custom Fan Curve")}</h2>
          </div>
          <div className="flex gap-1.5">
            {(["cpu", "gpu"] as const).map((k) => (
              <button
                key={k}
                onClick={() => setTarget(k)}
                className={
                  "px-3 py-1 text-xs font-bold uppercase rounded-xs border cursor-pointer " +
                  (target === k
                    ? "bg-[#FF1744]/25 border-[#FF1744] text-white"
                    : "bg-white/5 border-white/10 text-slate-400")
                }
              >
                {t(k === "cpu" ? "CPU Fan" : "GPU Fan")}
              </button>
            ))}
          </div>
        </div>

        <svg viewBox="0 0 500 180" className="w-full h-44 bg-[#07090F] border border-white/10 rounded-xs">
          {[25, 50, 75, 100].map((v) => {
            const y = 160 - (v / 100) * 140;
            return (
              <g key={v}>
                <line x1="20" y1={y} x2="480" y2={y} stroke="rgba(255,255,255,0.06)" />
                <text x="4" y={y + 3} fill="#64748B" fontSize="9">{v}%</text>
              </g>
            );
          })}
          <polyline
            fill="none"
            stroke={target === "cpu" ? "#00E5FF" : "#FF1744"}
            strokeWidth="3"
            points={pts}
            style={{ filter: "drop-shadow(0 0 6px rgba(0,229,255,0.5))" }}
          />
          {curve.temps.map((t, i) => {
            const x = ((t - 30) / 70) * 460 + 20;
            const y = 160 - (curve.speeds[i] / 100) * 140;
            return (
              <g key={i}>
                <circle cx={x} cy={y} r="5" fill="#08090D" stroke={target === "cpu" ? "#00E5FF" : "#FF1744"} strokeWidth="2.5" />
                <text x={x - 10} y="175" fill="#94A3B8" fontSize="9">{t}°C</text>
              </g>
            );
          })}
        </svg>

        <div className="grid grid-cols-8 gap-2">
          {curve.temps.map((t, i) => (
            <div key={i} className="bg-white/5 border border-white/10 p-2 rounded-xs flex flex-col items-center gap-1">
              <span className="text-[10px] font-mono text-slate-400">{t}°C</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={curve.speeds[i]}
                onChange={(e) => updateSpeed(i, Number(e.target.value))}
                className="w-full"
              />
              <span className="text-[11px] font-bold font-mono text-white">{curve.speeds[i]}%</span>
            </div>
          ))}
        </div>

        <button
          onClick={() => onApplyFanCurve(target === "gpu", curve)}
          className="w-full py-2.5 bg-[#FF1744] hover:bg-[#ff2e55] text-white text-xs font-black tracking-widest uppercase rounded-xs flex items-center justify-center gap-2 cursor-pointer transition-all shadow-[0_0_20px_rgba(255,23,68,0.35)]"
        >
          <Save className="w-4 h-4" /> {t("Apply {target} Fan Curve", { target: target.toUpperCase() })}
        </button>
      </div>

      {/* Power Limits */}
      <div className="col-span-2 cyber-card p-5 flex flex-col justify-between space-y-4">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-[#FF1744]" />
              <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("CPU & GPU Power Limits")}</h2>
            </div>
            {customActive ? (
              <span
                className="shrink-0 px-2 py-0.5 text-[10px] font-black tracking-wider rounded-xs border border-[#FF1744] bg-[#FF1744]/20 text-white shadow-[0_0_10px_rgba(255,23,68,0.35)]"
                title={ko ? "수동 전력 제한이 적용되어 있습니다" : "Custom power limits are applied"}
              >
                {ko ? "수동 적용 중" : "Custom Active"}
              </span>
            ) : (
              <span
                className="shrink-0 px-2 py-0.5 text-[10px] font-bold tracking-wider rounded-xs border border-white/10 bg-white/5 text-slate-500"
                title={ko ? "현재 성능 프로필의 기본 전력 제한" : "Stock power limits of the current profile"}
              >
                {ko ? "기본값" : "Default"}
              </span>
            )}
          </div>

          {/* Power Limit Profiles */}
          <div className="space-y-2 p-2.5 bg-white/[0.03] border border-white/10 rounded-xs">
            <div className="flex items-center gap-1.5">
              <Bookmark className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span className="text-[11px] font-black tracking-wider uppercase text-slate-200">
                {ko ? "전력 제한 프로필" : "Power Limit Profiles"}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BUILTIN_PROFILES.map((p) => {
                const name = ko ? p.ko : p.en;
                const sel = selectedProfile === p.id && selectedMatches;
                return (
                  <button
                    key={p.id}
                    onClick={() => loadProfile(p.id, name, p)}
                    title={"PL1 " + p.pl1 + "W · PL2 " + p.pl2 + "W · GPU +" + p.boost + "W · " + p.temp + "°C"}
                    className={
                      "px-2 py-1 text-[11px] font-bold rounded-xs border cursor-pointer transition-all " +
                      (sel
                        ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white shadow-[0_0_8px_rgba(0,229,255,0.35)]"
                        : "bg-white/5 border-white/10 text-slate-300 hover:border-white/30")
                    }
                  >
                    {name}
                  </button>
                );
              })}
              {savedProfiles.map((p) => {
                const sel = selectedProfile === p.id && selectedMatches;
                return (
                  <span
                    key={p.id}
                    className={
                      "inline-flex items-center rounded-xs border transition-all " +
                      (sel
                        ? "bg-[#FF1744]/20 border-[#FF1744] text-white shadow-[0_0_8px_rgba(255,23,68,0.35)]"
                        : "bg-white/5 border-white/10 text-slate-300 hover:border-white/30")
                    }
                  >
                    <button
                      onClick={() => loadProfile(p.id, p.name, p)}
                      title={"PL1 " + p.pl1 + "W · PL2 " + p.pl2 + "W · GPU +" + p.boost + "W · " + p.temp + "°C"}
                      className="pl-2 pr-1 py-1 text-[11px] font-bold cursor-pointer max-w-[120px] truncate"
                    >
                      {p.name}
                    </button>
                    <button
                      onClick={() => deleteProfile(p.id)}
                      title={ko ? "프로필 삭제" : "Delete profile"}
                      aria-label={(ko ? "프로필 삭제: " : "Delete profile: ") + p.name}
                      className="pr-1.5 pl-0.5 py-1 text-slate-500 hover:text-[#FF1744] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={profileNameInput}
                maxLength={24}
                onChange={(e) => setProfileNameInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveProfile();
                }}
                placeholder={ko ? "현재 값 저장: 프로필 이름" : "Save current: profile name"}
                className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-[#07090F] border border-white/10 rounded-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-[#00E5FF]/60"
              />
              <button
                onClick={saveProfile}
                disabled={!profileNameInput.trim()}
                className="px-2.5 py-1 text-[11px] font-black rounded-xs border border-[#00E5FF]/60 bg-[#00E5FF]/10 text-white hover:bg-[#00E5FF]/20 cursor-pointer disabled:opacity-40 disabled:cursor-default transition-all"
              >
                {ko ? "저장" : "Save"}
              </button>
            </div>
            {loadedProfileName && selectedMatches && (
              <p className="text-[10px] leading-snug text-[#00E5FF]">
                {ko
                  ? "'" + loadedProfileName + "' 값을 슬라이더에 불러왔습니다. 확인·조정 후 [전력 제한 적용]을 누르세요."
                  : "Loaded '" + loadedProfileName + "' into the sliders. Review or tweak, then click [Apply Power Limits]."}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">{t("CPU Sustained Power (PL1 / SPL)")}</span>
              <span className="font-mono font-bold text-[#00E5FF]">{pl1} W</span>
            </div>
            <p className="text-[10px] leading-snug text-slate-500">{t("Max power the CPU can keep using steadily while gaming or working (lower = cooler & quieter)")}</p>
            <input type="range" min={15} max={135} value={pl1} onChange={(e) => setPl1(Number(e.target.value))} className="w-full" />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">{t("CPU Peak Boost Power (PL2 / sPPT)")}</span>
              <span className="font-mono font-bold text-[#00E5FF]">{pl2} W</span>
            </div>
            <p className="text-[10px] leading-snug text-slate-500">{t("Peak boost power for short bursts like launching apps or loading")}</p>
            <input type="range" min={15} max={150} value={pl2} onChange={(e) => setPl2(Number(e.target.value))} className="w-full" />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">{t("GPU Extra Power (Dynamic Boost)")}</span>
              <span className="font-mono font-bold text-[#FF1744]">{gpuBoost} W</span>
            </div>
            <p className="text-[10px] leading-snug text-slate-500">{t("Extra power supplied to the graphics card (higher = more FPS, but more heat)")}</p>
            <input type="range" min={5} max={25} step={5} value={gpuBoost} onChange={(e) => setGpuBoost(Number(e.target.value))} className="w-full" />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">{t("GPU Target Temperature")}</span>
              <span className="font-mono font-bold text-amber-400">{gpuTemp} °C</span>
            </div>
            <p className="text-[10px] leading-snug text-slate-500">{t("Temperature the GPU aims to stay at (higher = more performance headroom, but hotter)")}</p>
            <input type="range" min={75} max={87} value={gpuTemp} onChange={(e) => setGpuTemp(Number(e.target.value))} className="w-full" />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex gap-2">
            <button
              onClick={() => void handleApplyPower()}
              className="flex-1 py-2.5 bg-[#00E5FF]/20 hover:bg-[#00E5FF]/30 border border-[#00E5FF] text-white text-xs font-black tracking-wider uppercase rounded-xs cursor-pointer transition-all"
            >
              {t("Apply Power Limits")}
            </button>
            <button
              onClick={() => void handleResetPower()}
              disabled={resetting}
              title={
                ko
                  ? `현재 성능 프로필(${profileName(normalizeMode(config.performance_mode))})의 기본 전력 제한으로 되돌립니다`
                  : `Restore stock power limits of the current profile (${profileName(normalizeMode(config.performance_mode))})`
              }
              className={
                "flex-1 py-2.5 border text-xs font-black tracking-wider rounded-xs flex items-center justify-center gap-1.5 transition-all disabled:opacity-60 " +
                (customActive
                  ? "bg-white/5 hover:bg-white/10 border-white/30 text-white cursor-pointer"
                  : "bg-transparent hover:bg-white/5 border-white/10 text-slate-500 hover:text-slate-300 cursor-pointer")
              }
            >
              <RotateCcw className={"w-3.5 h-3.5 " + (resetting ? "animate-spin" : "")} />
              {ko ? "적용 해제 (기본값)" : "Reset Default"}
            </button>
          </div>
          {status && (
            <p role="status" className={"text-[11px] leading-snug " + (status.ok ? "text-emerald-400" : "text-[#FF1744]")}>
              {status.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
