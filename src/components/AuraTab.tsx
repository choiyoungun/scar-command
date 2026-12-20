import { useEffect, useRef, useState } from "react";
import { Palette, Radio } from "lucide-react";
import { AuraConfig } from "../types";
import { useI18n } from "../i18n";

interface Props {
  aura: AuraConfig;
  auraPresent: boolean;
  onApply: (cfg: AuraConfig) => void;
}

const modes: { id: AuraConfig["mode"]; label: string; desc: string }[] = [
  { id: "static", label: "Static", desc: "Solid single color" },
  { id: "breathing", label: "Breathing", desc: "Dual-color smooth pulse" },
  { id: "color_cycle", label: "Color Cycle", desc: "Full spectrum fade" },
  { id: "rainbow", label: "Rainbow Wave", desc: "Dynamic RGB wave" },
  { id: "strobing", label: "Strobe", desc: "High-energy flash" },
  { id: "off", label: "Off", desc: "Disable keyboard & lightbar" },
];

const presets = [
  { name: "ROG Crimson", c1: "#FF1744", c2: "#00E5FF" },
  { name: "Cyber Cyan", c1: "#00E5FF", c2: "#7C4DFF" },
  { name: "Neon Violet", c1: "#A855F7", c2: "#FF1744" },
  { name: "Toxic Lime", c1: "#22C55E", c2: "#00E5FF" },
  { name: "Solar Gold", c1: "#F59E0B", c2: "#FF1744" },
  { name: "Arctic White", c1: "#FFFFFF", c2: "#38BDF8" },
];

const brightnessLabels = ["OFF", "33%", "66%", "100%"] as const;
const speedOrder: AuraConfig["speed"][] = ["slow", "medium", "fast"];

export function AuraTab({ aura, auraPresent, onApply }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AuraConfig>(aura);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(aura);
  }, [aura]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const applyImmediate = (next: AuraConfig) => {
    setDraft(next);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    onApply(next);
  };

  const applyDebounced = (next: AuraConfig) => {
    setDraft(next);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onApply(next);
    }, 90);
  };

  const speedIdx = Math.max(0, speedOrder.indexOf(draft.speed));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black tracking-wider uppercase text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-[#FF1744]" />
            {t("Aura RGB Engine")}
          </h2>
          <p className="text-xs text-slate-400">
            {t("Direct USB HID keyboard & lightbar control (VID_0B05 · zero Armoury Crate overhead)")}
          </p>
        </div>
        <span
          className={
            "px-3 py-1 text-[11px] font-mono font-bold rounded-xs border " +
            (auraPresent
              ? "border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]"
              : "border-amber-500/40 bg-amber-500/10 text-amber-400")
          }
        >
          {auraPresent ? t("HID DEVICE CONNECTED") : t("HID DEVICE NOT FOUND")}
        </span>
      </div>

      {/* Mode Grid */}
      <div className="grid grid-cols-3 gap-3">
        {modes.map((m) => (
          <button
            key={m.id}
            onClick={() => applyImmediate({ ...draft, mode: m.id })}
            className={
              "cyber-card p-3.5 text-left cursor-pointer transition-all " +
              (draft.mode === m.id ? "cyber-card-crimson bg-[#FF1744]/15" : "hover:border-white/25")
            }
          >
            <div className="text-xs font-black tracking-wider uppercase text-white">{t(m.label)}</div>
            <div className="text-[10px] text-slate-400 mt-1">{t(m.desc)}</div>
          </button>
        ))}
      </div>

      {/* Colors, Brightness, Speed */}
      <div className="grid grid-cols-2 gap-4">
        <div className="cyber-card p-4 space-y-4">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400">{t("Colors & Presets")}</div>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span>{t("Primary")}</span>
              <input
                type="color"
                value={draft.primary_color}
                onChange={(e) => applyDebounced({ ...draft, primary_color: e.target.value })}
                className="w-9 h-7 bg-transparent cursor-pointer"
              />
              <span className="font-mono text-slate-400">{draft.primary_color}</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <span>{t("Secondary")}</span>
              <input
                type="color"
                value={draft.secondary_color}
                onChange={(e) => applyDebounced({ ...draft, secondary_color: e.target.value })}
                className="w-9 h-7 bg-transparent cursor-pointer"
              />
              <span className="font-mono text-slate-400">{draft.secondary_color}</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            {presets.map((p) => (
              <button
                key={p.name}
                onClick={() => applyImmediate({ ...draft, primary_color: p.c1, secondary_color: p.c2 })}
                className="px-2.5 py-1 text-[11px] font-semibold bg-white/5 hover:bg-white/10 border border-white/10 rounded-xs flex items-center gap-1.5 cursor-pointer"
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: p.c1 }} />
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="cyber-card p-4 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            {/* Snapped Brightness Slider */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-widest text-slate-400">{t("Brightness (0–3)")}</span>
                <span className="font-mono font-bold text-[#00E5FF]">
                  {brightnessLabels[Math.max(0, Math.min(3, draft.brightness))]}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3}
                step={1}
                value={draft.brightness}
                onChange={(e) => applyImmediate({ ...draft, brightness: Number(e.target.value) })}
                className="w-full accent-[#00E5FF] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                {brightnessLabels.map((lbl, idx) => (
                  <span key={lbl} className={draft.brightness === idx ? "text-[#00E5FF] font-bold" : ""}>
                    {lbl}
                  </span>
                ))}
              </div>
            </div>

            {/* Snapped Effect Speed Slider */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold uppercase tracking-widest text-slate-400">{t("Effect Speed")}</span>
                <span className="font-mono font-bold uppercase text-[#FF1744]">{t(draft.speed)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={1}
                value={speedIdx}
                onChange={(e) => applyImmediate({ ...draft, speed: speedOrder[Number(e.target.value)] })}
                className="w-full accent-[#FF1744] cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono uppercase text-slate-500">
                {speedOrder.map((s, idx) => (
                  <span key={s} className={speedIdx === idx ? "text-[#FF1744] font-bold" : ""}>
                    {t(s)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="w-full py-2 px-3 rounded-xs border border-[#00E5FF]/25 bg-[#00E5FF]/8 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-2 font-bold text-[#00E5FF] tracking-wide">
              <Radio className="w-3.5 h-3.5" />
              {t("Live Auto-Apply")}
            </span>
            <span className="text-slate-400">{t("Changes apply immediately to keyboard")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
