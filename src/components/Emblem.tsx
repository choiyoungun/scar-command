export function Emblem({ className = "w-10 h-10", glow = true }: { className?: string; glow?: boolean }) {
  return (
    <svg
      viewBox="0 0 256 256"
      className={className + (glow ? " drop-shadow-[0_0_10px_rgba(255,23,68,0.55)]" : "")}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="embShield" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#1B2233" />
          <stop offset="100%" stopColor="#08090D" />
        </linearGradient>
        <linearGradient id="embCore" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FF4D6D" />
          <stop offset="100%" stopColor="#B3001B" />
        </linearGradient>
      </defs>
      <polygon points="128,8 236,54 220,178 128,248 36,178 20,54" fill="url(#embShield)" stroke="#FF1744" strokeWidth="9" />
      <polygon points="128,24 220,62 207,170 128,230 49,170 36,62" fill="none" stroke="#00E5FF" strokeOpacity="0.35" strokeWidth="3" />
      <path d="M128 52 L182 104 L158 196 L128 214 L98 196 L74 104 Z" fill="url(#embCore)" />
      <path d="M128 78 L160 110 L144 176 L128 186 L112 176 L96 110 Z" fill="#08090D" />
      <path d="M128 100 L144 116 L128 164 L112 116 Z" fill="#00E5FF" />
      <line x1="44" y1="70" x2="70" y2="80" stroke="#00E5FF" strokeWidth="4" strokeLinecap="round" />
      <line x1="212" y1="70" x2="186" y2="80" stroke="#00E5FF" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function ModeGlyph({ kind, className = "w-6 h-6" }: { kind: "silent" | "balanced" | "turbo"; className?: string }) {
  if (kind === "silent") {
    return (
      <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
        <path d="M24 4 L42 11 V24 C42 34 34 41 24 44 C14 41 6 34 6 24 V11 Z" fill="none" stroke="currentColor" strokeWidth="3" />
        <path d="M14 27 C18 20 30 20 34 27" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        <circle cx="24" cy="30" r="2.5" fill="currentColor" />
      </svg>
    );
  }
  if (kind === "balanced") {
    return (
      <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
        <circle cx="24" cy="24" r="18" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="4 3" />
        <path d="M24 24 L34 15" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="24" cy="24" r="3" fill="currentColor" />
        <path d="M10 36 H38" stroke="currentColor" strokeWidth="2" strokeOpacity="0.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path d="M27 3 L9 27 H22 L19 45 L39 19 H26 Z" fill="currentColor" fillOpacity="0.9" />
      <path d="M4 12 L12 12 M36 36 L44 36" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.6" />
    </svg>
  );
}
