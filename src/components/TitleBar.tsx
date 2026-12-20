import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Emblem } from "./Emblem";
import { LanguageToggle, useI18n } from "../i18n";

export function TitleBar({ subtitle }: { subtitle?: string }) {
  const { t } = useI18n();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    win.isMaximized().then(setMaximized).catch(() => {});
    win
      .onResized(() => {
        win.isMaximized().then(setMaximized).catch(() => {});
      })
      .then((f) => {
        unlisten = f;
      })
      .catch(() => {});
    return () => unlisten?.();
  }, []);

  const win = getCurrentWindow();

  return (
    <div className="relative h-9 shrink-0 flex items-stretch bg-[#07080C] border-b border-white/10 select-none">
      {/* neon accent line */}
      <div className="absolute left-0 right-0 top-0 h-[2px] bg-gradient-to-r from-[#FF1744] via-[#FF1744]/40 to-[#00E5FF] shadow-[0_0_10px_rgba(255,23,68,0.6)]" />

      <div data-tauri-drag-region className="flex-1 flex items-center gap-2.5 pl-3 min-w-0">
        <Emblem className="w-5 h-5 pointer-events-none" glow={false} />
        <span data-tauri-drag-region className="text-[11px] font-black tracking-[0.22em] uppercase text-white pointer-events-none">
          SCAR <span className="text-[#FF1744]">COMMAND</span>
        </span>
        {subtitle && (
          <span data-tauri-drag-region className="text-[10px] font-mono text-slate-500 truncate pointer-events-none">
            // {subtitle}
          </span>
        )}
      </div>

      <div className="flex items-center pr-2">
        <LanguageToggle compact />
      </div>
      <div className="flex items-stretch">
        <button
          aria-label={t("Minimize")} title={t("Minimize")}
          onClick={() => win.minimize().catch(() => {})}
          className="w-11 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <svg width="10" height="10" viewBox="0 0 10 10"><line x1="0" y1="5" x2="10" y2="5" stroke="currentColor" strokeWidth="1.2" /></svg>
        </button>
        <button
          aria-label={maximized ? t("Restore") : t("Maximize")} title={maximized ? t("Restore") : t("Maximize")}
          onClick={() => win.toggleMaximize().catch(() => {})}
          className="w-11 flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          {maximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x="0.6" y="2.6" width="6.8" height="6.8" fill="none" stroke="currentColor" strokeWidth="1.2" />
              <path d="M2.6 2.6 V0.6 H9.4 V7.4 H7.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10"><rect x="0.6" y="0.6" width="8.8" height="8.8" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          )}
        </button>
        <button
          aria-label={t("Close")} title={t("Close")}
          onClick={() => win.close().catch(() => {})}
          className="w-11 flex items-center justify-center text-slate-400 hover:text-white hover:bg-[#FF1744] transition-colors cursor-pointer"
        >
          <svg width="10" height="10" viewBox="0 0 10 10">
            <line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" strokeWidth="1.2" />
            <line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
      </div>
    </div>
  );
}
