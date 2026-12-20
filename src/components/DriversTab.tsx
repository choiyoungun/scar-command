import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AlertTriangle, CheckCircle2, Cpu, Download, ExternalLink, HelpCircle, RefreshCw, ShieldAlert } from "lucide-react";
import { AsusUpdateReport, DriverUpdateItem, HardwareInfo } from "../types";
import { useI18n } from "../i18n";

interface Props {
  hardware: HardwareInfo | null;
  onHud: (msg: string) => void;
}

type FilterMode = "all" | "updates" | "up_to_date";

export function DriversTab({ hardware, onHud }: Props) {
  const { t } = useI18n();
  const [report, setReport] = useState<AsusUpdateReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterMode>("all");

  const loadUpdates = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<AsusUpdateReport>("fetch_asus_updates", { modelOverride: null });
      setReport(res);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (hardware?.capabilities.asus_drivers) {
      loadUpdates();
    }
  }, [hardware?.capabilities.support_model]);

  const openDownload = async (item: DriverUpdateItem) => {
    try {
      await invoke("open_external_url", { url: item.download_url });
      onHud(t("Opened official ASUS download link"));
    } catch (e) {
      onHud(String(e));
    }
  };

  const renderStatusBadge = (status: DriverUpdateItem["status"]) => {
    if (status === "update_available") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-[#FF1744]/20 text-[#FF5252] border border-[#FF1744]/40">
          <AlertTriangle className="w-3 h-3" />
          {t("Update Available")}
        </span>
      );
    }
    if (status === "up_to_date") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-[#00E5FF]/15 text-[#00E5FF] border border-[#00E5FF]/35">
          <CheckCircle2 className="w-3 h-3" />
          {t("Up to Date")}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-white/10 text-slate-300 border border-white/15">
        <HelpCircle className="w-3 h-3" />
        {t("Check")}
      </span>
    );
  };

  const filteredDrivers = (report?.driver_items ?? []).filter((d) => {
    if (filter === "updates") return d.status === "update_available";
    if (filter === "up_to_date") return d.status === "up_to_date";
    return true;
  });

  // Group drivers by category preserving API order
  const grouped = filteredDrivers.reduce<Record<string, DriverUpdateItem[]>>((acc, item) => {
    if (!acc[item.category]) acc[item.category] = [];
    acc[item.category].push(item);
    return acc;
  }, {});

  const totalChecked = (report?.bios_items.length ?? 0) + (report?.driver_items.length ?? 0);
  const upToDateCount =
    (report?.bios_items.filter((i) => i.status === "up_to_date").length ?? 0) +
    (report?.driver_items.filter((i) => i.status === "up_to_date").length ?? 0);

  if (hardware && !hardware.capabilities.asus_drivers) {
    return (
      <div className="cyber-card p-6 text-center space-y-2">
        <Cpu className="w-8 h-8 text-slate-500 mx-auto" />
        <div className="text-base font-bold text-white">{t("ASUS Official Driver & BIOS Checker")}</div>
        <div className="text-xs text-slate-400">
          {t("This system is not detected as an ASUS laptop or ASUS motherboard.")}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Summary & Controls */}
      <div className="cyber-card p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="text-[10px] font-bold tracking-[0.16em] uppercase text-slate-500">
              {t("Detected ASUS Support Model")}
            </div>
            <div className="text-base font-black text-white font-mono flex items-center gap-2 mt-0.5">
              <span>{report?.queried_model || hardware?.capabilities.support_model || "..."}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-xs bg-white/10 text-[#00E5FF]">
                {hardware?.device_kind === "desktop" ? t("Desktop Mode") : t("Laptop Mode")}
              </span>
            </div>
          </div>

          <div className="h-8 w-px bg-white/10 hidden sm:block" />

          <div>
            <div className="text-[10px] font-bold tracking-[0.16em] uppercase text-slate-500">
              {t("Local BIOS Version")}
            </div>
            <div className="text-sm font-mono font-bold text-slate-200 mt-0.5">
              {hardware?.bios_version || report?.local_bios || "-"}
            </div>
          </div>

          {report && (
            <>
              <div className="h-8 w-px bg-white/10 hidden sm:block" />
              <div className="flex items-center gap-2">
                <span className="px-2.5 py-1 rounded-xs bg-[#FF1744]/15 border border-[#FF1744]/35 text-xs font-mono font-bold text-[#FF5252]">
                  {t("Updates Available")}: {report.updates_available}
                </span>
                <span className="px-2.5 py-1 rounded-xs bg-[#00E5FF]/10 border border-[#00E5FF]/30 text-xs font-mono font-bold text-[#00E5FF]">
                  {t("Up to Date")}: {upToDateCount}
                </span>
                <span className="px-2.5 py-1 rounded-xs bg-white/5 border border-white/10 text-xs font-mono text-slate-300">
                  {t("Total")}: {totalChecked}
                </span>
              </div>
            </>
          )}
        </div>

        <button
          onClick={loadUpdates}
          disabled={loading}
          className="px-3.5 py-2 rounded-xs bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-xs font-bold text-[#00E5FF] flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={"w-3.5 h-3.5 " + (loading ? "animate-spin" : "")} />
          {loading ? t("Checking ASUS API...") : t("Refresh")}
        </button>
      </div>

      {error && (
        <div className="cyber-card border-rose-500/40 bg-rose-500/10 p-4 flex items-center justify-between gap-3">
          <div className="text-xs text-rose-300 font-mono">{error}</div>
          <button
            onClick={loadUpdates}
            className="px-3 py-1.5 rounded-xs bg-rose-500/20 hover:bg-rose-500/30 text-xs font-bold text-white cursor-pointer"
          >
            {t("Retry")}
          </button>
        </div>
      )}

      {loading && !report && (
        <div className="cyber-card p-10 text-center space-y-2">
          <RefreshCw className="w-6 h-6 text-[#00E5FF] animate-spin mx-auto" />
          <div className="text-sm font-bold text-white">{t("Fetching official ASUS BIOS & Driver list...")}</div>
          <div className="text-xs text-slate-400">
            {t("Comparing against locally installed Windows driver versions")}
          </div>
        </div>
      )}

      {/* BIOS Section */}
      {report && report.bios_items.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-bold tracking-[0.18em] uppercase text-slate-400 flex items-center gap-2">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
            {t("BIOS Firmware")}
          </div>

          <div className="rounded-xs border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {t("For safety, BIOS updates are never flashed automatically. Download the official ASUS package and follow the instructions with AC power connected.")}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {report.bios_items.map((b, idx) => (
              <div
                key={idx}
                className={
                  "cyber-card p-4 flex flex-wrap items-center justify-between gap-4 " +
                  (b.status === "update_available" ? "cyber-card-crimson" : "cyber-card-cyan")
                }
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-black text-white">{b.title}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-xs bg-white/10 text-slate-300">
                      {b.category}
                    </span>
                    {renderStatusBadge(b.status)}
                  </div>
                  {b.description && (
                    <div className="text-xs text-slate-400 line-clamp-2">{b.description}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-300 pt-1">
                    <span>
                      {t("Installed")}: <strong className="text-white">{b.local_version || "-"}</strong>
                    </span>
                    <span>
                      {t("Latest")}: <strong className="text-[#00E5FF]">{b.latest_version}</strong>
                    </span>
                    {b.release_date && <span>{t("Released")}: {b.release_date}</span>}
                    {b.file_size && <span>{b.file_size}</span>}
                  </div>
                </div>

                <button
                  onClick={() => openDownload(b)}
                  className="px-3.5 py-2 rounded-xs bg-[#FF1744]/20 hover:bg-[#FF1744]/35 border border-[#FF1744]/50 text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {t("Download")}
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Drivers Section */}
      {report && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-bold tracking-[0.18em] uppercase text-slate-400">
              {t("Official ASUS Drivers")} ({filteredDrivers.length})
            </div>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "updates", label: "Update Available" },
                  { id: "up_to_date", label: "Up to Date" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  onClick={() => setFilter(f.id)}
                  className={
                    "px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer " +
                    (filter === f.id
                      ? "bg-[#FF1744] text-white"
                      : "bg-white/5 text-slate-400 hover:text-white hover:bg-white/10")
                  }
                >
                  {t(f.label)}
                </button>
              ))}
            </div>
          </div>

          {Object.keys(grouped).length === 0 ? (
            <div className="cyber-card p-6 text-center text-xs text-slate-400">
              {t("No drivers match the selected filter.")}
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(grouped).map(([category, items]) => (
                <div key={category} className="space-y-2">
                  <div className="text-[11px] font-black tracking-[0.14em] uppercase text-[#00E5FF] pl-1">
                    {category}
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {items.map((drv, idx) => (
                      <div
                        key={idx}
                        className="cyber-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:border-white/25 transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">{drv.title}</span>
                            {renderStatusBadge(drv.status)}
                          </div>
                          <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400">
                            <span>
                              {t("Installed")}:{" "}
                              <strong className="text-slate-200">{drv.local_version ?? t("Not matched")}</strong>
                            </span>
                            <span>
                              {t("Latest")}: <strong className="text-[#00E5FF]">{drv.latest_version}</strong>
                            </span>
                            {drv.release_date && <span>{drv.release_date}</span>}
                            {drv.file_size && <span>{drv.file_size}</span>}
                          </div>
                        </div>

                        <button
                          onClick={() => openDownload(drv)}
                          className="px-3 py-1.5 rounded-xs bg-white/8 hover:bg-[#00E5FF]/20 border border-white/15 hover:border-[#00E5FF]/40 text-xs font-bold text-slate-200 hover:text-white flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {t("Download")}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
