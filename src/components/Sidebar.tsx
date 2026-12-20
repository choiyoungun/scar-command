import { Cpu, Fan, KeyRound, Palette, Settings } from "lucide-react";
import { HardwareInfo, TabId } from "../types";
import { Emblem } from "./Emblem";
import { useI18n } from "../i18n";

interface SidebarProps {
  active: TabId;
  onSelect: (t: TabId) => void;
  acpiOk: boolean;
  auraOk: boolean;
  nfcOk: boolean;
  hardware?: HardwareInfo | null;
}

const navItems: { id: TabId; label: string; sub: string; icon: typeof Cpu }[] = [
  { id: "dashboard", label: "Dashboard", sub: "Performance · GPU · Display", icon: Cpu },
  { id: "fans", label: "Fans & Power", sub: "Fan curves · Power limits", icon: Fan },
  { id: "aura", label: "RGB Lighting", sub: "Aura compatible · Keyboard lighting", icon: Palette },
  { id: "keystone", label: "NFC Key", sub: "Keystone II compatible · Shadow Vault", icon: KeyRound },
  { id: "settings", label: "Settings", sub: "Startup · Tray · Updates", icon: Settings },
];

export function Sidebar({ active, onSelect, acpiOk, auraOk, nfcOk, hardware }: SidebarProps) {
  const { t } = useI18n();
  return (
    <aside className="w-60 shrink-0 bg-[#0B0D14]/95 border-r border-white/10 flex flex-col justify-between p-4 select-none">
      <div>
        <div className="flex items-center gap-3 px-1 pb-5 mb-4 border-b border-white/10">
          <Emblem className="w-10 h-10 shrink-0" />
          <div>
            <div className="text-base font-black tracking-[0.15em] text-white leading-none">
              SCAR <span className="text-[#FF1744]">CMD</span>
            </div>
            <div className="text-[10px] tracking-[0.18em] text-[#00E5FF] font-semibold mt-1 uppercase">
              {hardware?.short_model ? hardware.short_model + " " + t("SUITE") : t("CONTROL SUITE")}
            </div>
          </div>
        </div>

        <nav className="space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            const unsupported = item.id === "keystone" && !nfcOk;
            return (
              <button
                key={item.id}
                onClick={() => onSelect(item.id)}
                className={
                  "w-full flex items-center gap-3 px-3 py-2.5 text-left transition-all cursor-pointer relative rounded-sm " +
                  (unsupported ? "opacity-45 " : "") +
                  (isActive
                    ? "bg-gradient-to-r from-[#FF1744]/25 to-transparent text-white border-l-2 border-[#FF1744]"
                    : "text-slate-400 hover:text-white hover:bg-white/5 border-l-2 border-transparent")
                }
              >
                <Icon className={"w-4 h-4 shrink-0 " + (isActive ? "text-[#FF1744]" : "text-slate-500")} />
                <div>
                  <div className="text-sm font-bold tracking-wide">{t(item.label)}</div>
                  <div className="text-[10px] text-slate-500">{unsupported ? t("Unsupported · No NFC reader") : t(item.sub)}</div>
                  {unsupported && (
                    <span className="absolute right-2 top-2 text-[9px] font-mono px-1.5 py-0.5 rounded-xs bg-white/10 text-slate-400">{t("Unsupported")}</span>
                  )}
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="cyber-card p-3 space-y-2">
        <div className="text-[10px] font-bold tracking-[0.16em] uppercase text-slate-500">{t("Hardware Links")}</div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">ATKACPI</span>
          <span className={"font-mono font-bold " + (acpiOk ? "text-[#00E5FF]" : "text-rose-500")}>
            {acpiOk ? "ONLINE" : "OFFLINE"}
          </span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">RGB HID</span>
          <span className={"font-mono font-bold " + (auraOk ? "text-[#00E5FF]" : "text-amber-400")}>
            {auraOk ? "VID_0B05" : "STANDBY"}
          </span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">NFC KEY</span>
          <span className={"font-mono font-bold " + (nfcOk ? "text-[#FF1744]" : "text-slate-500")}>
            {nfcOk ? "READY" : t("Unsupported")}
          </span>
        </div>
      </div>
    </aside>
  );
}
