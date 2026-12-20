interface GaugeProps {
  label: string;
  value: number;
  max: number;
  unit: string;
  sublabel?: string;
  accent?: "crimson" | "cyan" | "amber";
}

export function Gauge({ label, value, max, unit, sublabel, accent = "crimson" }: GaugeProps) {
  const pct = Math.max(0, Math.min(1, value / (max || 1)));
  const r = 44;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * 0.75;
  const dashOffset = arcLen * (1 - pct);

  const colorMap = {
    crimson: { stroke: "#FF1744", glow: "rgba(255,23,68,0.65)", text: "text-[#FF1744]", dot: "bg-[#FF1744]" },
    cyan: { stroke: "#00E5FF", glow: "rgba(0,229,255,0.6)", text: "text-[#00E5FF]", dot: "bg-[#00E5FF]" },
    amber: { stroke: "#FFAB00", glow: "rgba(255,171,0,0.6)", text: "text-amber-400", dot: "bg-amber-400" },
  }[accent];

  // Segmented tick marks around the 270° arc (gap at the bottom)
  const ticks = Array.from({ length: 28 }, (_, i) => {
    const t = i / 27;
    const angle = ((135 + t * 270) * Math.PI) / 180; // start bottom-left, clockwise
    const major = i % 3 === 0;
    const r1 = 52;
    const r2 = major ? 58 : 56;
    const lit = t <= pct + 1e-6 && pct > 0;
    return {
      x1: 60 + r1 * Math.cos(angle),
      y1: 60 + r1 * Math.sin(angle),
      x2: 60 + r2 * Math.cos(angle),
      y2: 60 + r2 * Math.sin(angle),
      lit,
      major,
    };
  });

  return (
    <div className="cyber-card p-4 flex flex-col items-center relative overflow-hidden">
      <div className="w-full flex items-center justify-between mb-1 gap-2">
        <span className="text-[11px] font-bold tracking-[0.16em] uppercase text-slate-400 truncate" title={label}>
          {label}
        </span>
        <span className={"w-2 h-2 rounded-full shrink-0 shadow-[0_0_8px_currentColor] " + colorMap.dot} />
      </div>

      <div className="relative w-36 h-36 flex items-center justify-center">
        <svg viewBox="0 0 120 120" className="w-36 h-36">
          <defs>
            <radialGradient id={"gaugeBg-" + accent} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={colorMap.stroke} stopOpacity="0.10" />
              <stop offset="100%" stopColor={colorMap.stroke} stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="60" r="40" fill={"url(#gaugeBg-" + accent + ")"} />
          <circle cx="60" cy="60" r="33" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" strokeDasharray="2 4" />

          {ticks.map((tk, i) => (
            <line
              key={i}
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              stroke={tk.lit ? colorMap.stroke : "rgba(255,255,255,0.16)"}
              strokeWidth={tk.major ? 1.8 : 1.1}
              strokeLinecap="round"
              style={tk.lit ? { filter: "drop-shadow(0 0 2px " + colorMap.glow + ")" } : undefined}
            />
          ))}

          <g transform="rotate(135 60 60)">
            <circle
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={arcLen + " " + circ}
            />
            <circle
              cx="60"
              cy="60"
              r={r}
              fill="none"
              stroke={colorMap.stroke}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={arcLen + " " + circ}
              strokeDashoffset={dashOffset}
              style={{
                transition: "stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
                filter: "drop-shadow(0 0 6px " + colorMap.glow + ") drop-shadow(0 0 14px " + colorMap.glow + ")",
              }}
            />
          </g>
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <div className="text-2xl font-black tracking-tight text-white tabular-nums leading-none">
            {Number.isFinite(value) ? Math.round(value) : "--"}
          </div>
          <div className={"text-[10px] font-bold mt-1 tracking-widest " + colorMap.text}>{unit}</div>
        </div>
      </div>

      {/* Sublabel sits BELOW the arc so it never overlaps the gauge */}
      <div className="mt-1 min-h-[16px] text-[11px] text-slate-400 tabular-nums text-center leading-tight">
        {sublabel ?? ""}
      </div>
    </div>
  );
}
