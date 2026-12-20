import { KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { KeystoneStatus } from "../types";
import { useI18n } from "../i18n";

export function KeystoneBadge({ status, onClick }: { status: KeystoneStatus | null; onClick?: () => void }) {
  const { t } = useI18n();
  const present = status?.present ?? false;
  const auth = status?.authorized ?? true;

  return (
    <button
      onClick={onClick}
      className={
        "flex items-center gap-3 px-4 py-2 rounded-sm border transition-all cursor-pointer " +
        (present
          ? auth
            ? "bg-[#FF1744]/15 border-[#FF1744]/70 shadow-[0_0_20px_rgba(255,23,68,0.28)]"
            : "bg-amber-500/15 border-amber-400/70 shadow-[0_0_16px_rgba(251,191,36,0.25)]"
          : "bg-slate-900/80 border-slate-700/80 hover:border-[#00E5FF]/50")
      }
    >
      <div className="relative flex items-center justify-center">
        {present && (
          <span className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-[#FF1744] shadow-[0_0_5px_#FF1744]" />
        )}
        <KeyRound className={"w-4 h-4 relative " + (present ? "text-[#FF1744]" : "text-slate-500")} />
      </div>
      <div className="text-left">
        <div className="flex items-center gap-1.5">
          <span className={"text-xs font-extrabold tracking-widest uppercase " + (present ? "text-white" : "text-slate-400")}>
            {t("NFC Key")} : {present ? t("INSERTED") : t("REMOVED")}
          </span>
          {present && (auth ? <ShieldCheck className="w-3.5 h-3.5 text-[#00E5FF]" /> : <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />)}
        </div>
        <div className="text-[10px] font-mono text-slate-400">
          {status?.uid ? `UID ${status.uid}` : status?.reader_name ?? t("NFC Standby")}
        </div>
      </div>
    </button>
  );
}
