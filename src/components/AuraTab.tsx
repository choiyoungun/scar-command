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
  { id: "breathing", label: "Breathing", desc: "Dual-color breathing" },
  { id: "color_cycle", label: "Color Cycle", desc: "Spectrum cycle" },
  { id: "rainbow", label: "Rainbow", desc: "Neon wave" },
  { id: "strobing", label: "Strobing", desc: "Pulse blink" },
  { id: "off", label: "Off", desc: "Turn lighting off" },
];

const presets = [
  { name: "Crimson", c1: "#FF1744", c2: "#00E5FF" },
  { name: "Cyber Cyan", c1: "#00E5FF", c2: "#651FFF" },
  { name: "Plasma Violet", c1: "#AA00FF", c2: "#FF1744" },
  { name: "Toxic Neon", c1: "#00E676", c2: "#00E5FF" },
  { name: "Stealth White", c1: "#FFFFFF", c2: "#475569" },
];

const brightnessLabels = ["OFF", "33%", "66%", "100%"] as const;

export function AuraTab({ aura, auraPresent, onApply }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AuraConfig>(aura);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    setDraft(aura);
  }, [aura]);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const applyImmediate = (next: AuraConfig) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setDraft(next);
    onApply(next);
  };

  const applyDebounced = (next: AuraConfig) => {
    setDraft(next);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      onApply(next);
    }, 120);
  };

  const previewClass =
    draft.mode === "off" || draft.brightness === 0
      ? "bg-slate-900"
      : draft.mode === "rainbow" || draft.mode === "color_cycle"
      ? "animate-aura-rainbow"
      : draft.mode === "breathing"
      ? "animate-aura-breath"
      : draft.mode === "strobing"
      ? "animate-aura-strobe"
      : "";

  const previewStyle =
    draft.mode === "rainbow" || draft.mode === "color_cycle" || draft.mode === "off"
      ? {}
      : { background: `linear-gradient(90deg, ${draft.primary_color}, ${draft.secondary_color})` };

  return (
    <div className="space-y-4">
      {/* Live Lightbar Preview */}
      <div className="cyber-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Palette className="w-4 h-4 text-[#FF1744]" />
            <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("RGB Lighting · Aura compatible (VID_0B05 & PID_19B6)")}</h2>
          </div>
          <span className={"text-xs font-mono font-bold " + (auraPresent ? "text-[#00E5FF]" : "text-amber-400")}>
            {auraPresent ? t("HID INTERFACE READY") : t("HID NOT DETECTED")}
          </span>
        </div>
        <div className="h-5 w-full rounded-xs overflow-hidden border border-white/15 p-0.5 bg-black">
          <div
            className={"h-full w-full rounded-xs transition-all " + previewClass}
            style={{ ...previewStyle, opacity: draft.mode === "off" ? 0.1 : Math.max(0.25, draft.brightness / 3) }}
          />
        </div>
      </div>

      {/* Mode Grid */}
      <div className="grid grid-cols-6 gap-2.5">
        {modes.map((m) => (
          <button
            key={m.id}
            onClick={() => applyImmediate({ ...draft, mode: m.id })}
            className={
              "cyber-card p-3 text-left cursor-pointer transition-all " +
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
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold uppercase tracking-widest text-slate-400">{t("Brightness (0–3)")}</span>
              <span className="font-mono font-bold text-[#00E5FF]">{t("Level {n}", { n: draft.brightness })}</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((lvl) => (
                <button
                  key={lvl}
                  onClick={() => applyImmediate({ ...draft, brightness: lvl })}
                  className={
                    "py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                    (draft.brightness === lvl
                      ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {brightnessLabels[lvl]}
                </button>
              ))}
            </div>

            <div className="text-xs font-bold uppercase tracking-widest text-slate-400 pt-1">{t("Effect Speed")}</div>
            <div className="grid grid-cols-3 gap-2">
              {(["slow", "medium", "fast"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => applyImmediate({ ...draft, speed: s })}
                  className={
                    "py-1.5 text-xs font-bold uppercase rounded-xs border cursor-pointer " +
                    (draft.speed === s
                      ? "bg-[#FF1744]/20 border-[#FF1744] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {t(s)}
                </button>
              ))}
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
