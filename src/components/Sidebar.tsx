import { Cpu, DownloadCloud, Fan, Keyboard, KeyRound, Laptop, Monitor, Mouse, Palette, Settings, Zap } from "lucide-react";
import { HardwareInfo, TabId } from "../types";
import { Emblem } from "./Emblem";
import { useI18n } from "../i18n";

interface Props {
  hardware: HardwareInfo | null;
  active: TabId;
  onSelect: (t: TabId) => void;
  acpiOk: boolean;
  auraOk: boolean;
  nfcOk: boolean;
}

export function Sidebar({ hardware, active, onSelect, acpiOk, auraOk, nfcOk }: Props) {
  const { t } = useI18n();
  const caps = hardware?.capabilities;
  const isDesktop = caps?.device_kind === "desktop";

  const showFans = acpiOk && (caps ? caps.fan_power : true);
  const showAura = auraOk && (caps ? caps.rgb_aura : true);
  const showRazer = Boolean(caps?.razer_mouse);
  const showNfc = nfcOk && (caps ? caps.nfc_keystone : true);
  const showDrivers = caps ? caps.asus_drivers : true;

  const items: { id: TabId; label: string; sub: string; icon: typeof Cpu; show: boolean }[] = [
    { id: "dashboard", label: "Dashboard", sub: isDesktop ? "System & GPU" : "Perf & GPU", icon: Cpu, show: true },
    { id: "fans", label: "Fan & Power", sub: "Curves · PL1/PL2", icon: Fan, show: showFans },
    { id: "power", label: "Power Options", sub: "Plans · Boost · Net Fix", icon: Zap, show: true },
    { id: "aura", label: "RGB Lighting", sub: "Direct HID", icon: Palette, show: showAura },
    { id: "gpu", label: "AMD GPU", sub: "Telemetry & tuning", icon: Monitor, show: Boolean(caps?.amd_gpu) },
    { id: "razer", label: "Razer Mouse", sub: "DPI · Battery · RGB", icon: Mouse, show: showRazer },
    { id: "keyboard", label: "Keyboard", sub: "BT · Remap · Macros", icon: Keyboard, show: true },
    { id: "keystone", label: "NFC Key", sub: "Keystone II · Vault", icon: KeyRound, show: showNfc },
    { id: "drivers", label: "Drivers & BIOS", sub: "ASUS · MS Catalog", icon: DownloadCloud, show: true },
    { id: "settings", label: "Settings", sub: "Modules · Startup", icon: Settings, show: true },
  ];

  const hasAnyLink = caps?.amd_gpu || showFans || showAura || showRazer || showNfc || showDrivers;

  return (
    <aside className="w-60 shrink-0 border-r border-white/10 bg-[#090B11]/95 flex flex-col justify-between p-4 select-none overflow-y-auto">
      <div>
        <div className="flex items-center gap-3 px-2 py-3 mb-4 border-b border-white/10">
          <div className="w-10 h-10 rounded-sm bg-gradient-to-br from-[#FF1744] to-[#880E4F] flex items-center justify-center shadow-[0_0_20px_rgba(255,23,68,0.45)] shrink-0">
            <Emblem className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-black tracking-[0.18em] text-white">SCAR COMMAND</div>
            <div className="text-[10px] font-semibold tracking-widest text-[#FF1744] uppercase truncate">
              {hardware ? [hardware.short_model, hardware.gpu].filter(Boolean).join(" · ") : t("Detecting hardware...")}
            </div>
            {caps && (
              <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[9px] font-bold tracking-wider uppercase border border-white/15 bg-white/5 text-[#00E5FF]">
                {isDesktop ? <Monitor className="w-2.5 h-2.5" /> : <Laptop className="w-2.5 h-2.5" />}
                {isDesktop ? t("Desktop Mode") : t("Laptop Mode")}
              </div>
            )}
          </div>
        </div>

        <nav className="space-y-1">
          {items
            .filter((i) => i.show)
            .map((item) => {
              const Icon = item.icon;
              const isActive = active === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className={
                    "w-full flex items-center gap-3 px-3 py-2 rounded-sm text-left transition-all cursor-pointer " +
                    (isActive
                      ? "bg-[#FF1744]/15 text-white border-l-2 border-[#FF1744] shadow-[inset_0_0_20px_rgba(255,23,68,0.12)]"
                      : "text-slate-400 hover:text-white hover:bg-white/5 border-l-2 border-transparent")
                  }
                >
                  <Icon className={"w-4 h-4 shrink-0 " + (isActive ? "text-[#FF1744]" : "text-slate-500")} />
                  <div>
                    <div className="text-sm font-bold tracking-wide">{t(item.label)}</div>
                    <div className="text-[10px] text-slate-500">{t(item.sub)}</div>
                  </div>
                </button>
              );
            })}
        </nav>
      </div>

      {hasAnyLink && (
        <div className="cyber-card p-3 space-y-1.5 mt-3">
          <div className="text-[10px] font-bold tracking-[0.16em] uppercase text-slate-500">{t("Hardware Links")}</div>
          {showFans && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">ATKACPI</span>
              <span className="font-mono font-bold text-[#00E5FF]">ONLINE</span>
            </div>
          )}
          {showAura && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">RGB HID</span>
              <span className="font-mono font-bold text-[#00E5FF]">VID_0B05</span>
            </div>
          )}
          {showRazer && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">RAZER HID</span>
              <span className="font-mono font-bold text-[#22C55E]">VID_1532</span>
            </div>
          )}
          {showNfc && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">NFC KEY</span>
              <span className="font-mono font-bold text-[#FF1744]">READY</span>
            </div>
          )}
          {showDrivers && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">ASUS API</span>
              <span className="font-mono font-bold text-[#00E5FF]">READY</span>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
