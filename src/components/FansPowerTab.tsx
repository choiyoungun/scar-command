import { useState } from "react";
import { Fan, Flame, Save } from "lucide-react";
import { AppConfig, FanCurve } from "../types";
import { useI18n } from "../i18n";

interface Props {
  config: AppConfig;
  onApplyFanCurve: (isGpu: boolean, curve: FanCurve) => void;
  onApplyPower: (pl1: number, pl2: number, gpuBoost: number, gpuTemp: number) => void;
}

export function FansPowerTab({ config, onApplyFanCurve, onApplyPower }: Props) {
  const { t } = useI18n();
  const [target, setTarget] = useState<"cpu" | "gpu">("cpu");
  const [cpuCurve, setCpuCurve] = useState<FanCurve>(config.cpu_fan_curve);
  const [gpuCurve, setGpuCurve] = useState<FanCurve>(config.gpu_fan_curve);
  const [pl1, setPl1] = useState(config.cpu_pl1);
  const [pl2, setPl2] = useState(config.cpu_pl2);
  const [gpuBoost, setGpuBoost] = useState(config.gpu_dynamic_boost);
  const [gpuTemp, setGpuTemp] = useState(config.gpu_temp_target);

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
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#FF1744]" />
            <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("CPU & GPU Power Limits")}</h2>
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

        <button
          onClick={() => onApplyPower(pl1, pl2, gpuBoost, gpuTemp)}
          className="w-full py-2.5 bg-[#00E5FF]/20 hover:bg-[#00E5FF]/30 border border-[#00E5FF] text-white text-xs font-black tracking-widest uppercase rounded-xs cursor-pointer transition-all"
        >
          {t("Apply Power Limits")}
        </button>
      </div>
    </div>
  );
}
