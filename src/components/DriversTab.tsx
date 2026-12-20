import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Bluetooth,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  HelpCircle,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from "lucide-react";
import {
  AsusUpdateReport,
  CatalogDriverItem,
  CatalogInstallResult,
  CatalogBatchInstallItem,
  CatalogBatchInstallResult,
  CatalogScanReport,
  DriverUpdateItem,
  HardwareInfo,
} from "../types";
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

  // Microsoft Update Catalog WHQL state
  const [catalogReport, setCatalogReport] = useState<CatalogScanReport | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [installingId, setInstallingId] = useState<string | null>(null);
  const [lastInstall, setLastInstall] = useState<CatalogInstallResult | null>(null);
  const [batchInstalling, setBatchInstalling] = useState(false);
  const [batchResult, setBatchResult] = useState<CatalogBatchInstallResult | null>(null);

  const isAsus = hardware ? hardware.capabilities.asus_drivers : true;

  const loadUpdates = async (silent = false) => {
    if (!isAsus) return;
    setLoading(true);
    if (!silent) setError(null);
    try {
      const res = await invoke<AsusUpdateReport>("fetch_asus_updates", { modelOverride: null });
      setReport(res);
      setError(null);
    } catch (e) {
      if (!silent) setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const loadCatalog = async (silent = false) => {
    setCatalogLoading(true);
    if (!silent) setCatalogError(null);
    try {
      const res = await invoke<CatalogScanReport>("scan_catalog_drivers");
      setCatalogReport(res);
      setCatalogError(null);
    } catch (e) {
      if (!silent) setCatalogError(String(e));
    } finally {
      setCatalogLoading(false);
    }
  };

  const lastRefresh = useRef(-Infinity);
  const refreshState = useRef({ busy: false, isAsus: false, loadUpdates, loadCatalog });
  useEffect(() => {
    refreshState.current = {
      busy: loading || catalogLoading || Boolean(installingId) || batchInstalling,
      isAsus: Boolean(hardware?.capabilities.asus_drivers),
      loadUpdates,
      loadCatalog,
    };
  });

  useEffect(() => {
    const refresh = () => {
      const current = refreshState.current;
      const now = performance.now();
      if (current.busy || now - lastRefresh.current < 10_000) return;
      lastRefresh.current = now;
      if (current.isAsus) void current.loadUpdates(true);
      void current.loadCatalog(true);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  useEffect(() => {
    loadCatalog();
  }, []);

  useEffect(() => {
    if (hardware?.capabilities.asus_drivers) {
      loadUpdates();
    }
  }, [hardware?.capabilities.support_model]);

  const installCatalogItem = async (item: CatalogDriverItem) => {
    if (!item.catalog_update_id || batchInstalling) return;
    setInstallingId(item.catalog_update_id);
    setLastInstall(null);
    setBatchResult(null);
    try {
      const res = await invoke<CatalogInstallResult>("install_catalog_driver", {
        updateId: item.catalog_update_id,
        isRealtekLan: item.is_realtek_lan,
      });
      setLastInstall(res);
      onHud(
        res.realtek_power_reapplied
          ? `${res.message} (${t("Realtek power-saving re-disabled")})`
          : res.message
      );
      await loadCatalog();
    } catch (e) {
      onHud(t("Catalog Install Error: ") + String(e));
    } finally {
      setInstallingId(null);
    }
  };

  const catalogUpdateItems = (catalogReport?.items ?? []).filter(
    (i) => i.status === "update_available" && Boolean(i.catalog_update_id)
  );

  const installAllCatalog = async () => {
    const targets = catalogUpdateItems;
    if (targets.length === 0 || batchInstalling || installingId) return;
    setBatchInstalling(true);
    setBatchResult(null);
    setLastInstall(null);
    try {
      const items: CatalogBatchInstallItem[] = targets.map((item) => ({
        update_id: item.catalog_update_id as string,
        hardware_id: item.hardware_id,
        title: item.catalog_title ?? item.device_name,
        category: item.device_class,
        is_realtek_lan: item.is_realtek_lan,
      }));
      const res = await invoke<CatalogBatchInstallResult>("install_all_catalog_drivers", { items });
      setBatchResult(res);
      let hud = t("{ok}/{total} installed", { ok: res.succeeded, total: res.total });
      if (res.failed > 0) hud += ` · ${t("{n} failed", { n: res.failed })}`;
      if (res.reboot_required) hud += ` · ${t("Reboot required to finish installation")}`;
      if (res.realtek_power_reapplied) hud += ` · ${t("Realtek power-saving re-disabled")}`;
      onHud(hud);
      await loadCatalog();
    } catch (e) {
      onHud(t("Batch Install Error: ") + String(e));
    } finally {
      setBatchInstalling(false);
    }
  };

  const openDownload = async (item: DriverUpdateItem) => {
    try {
      await invoke("open_external_url", { url: item.download_url });
      onHud(t("Opened official ASUS download link"));
    } catch (e) {
      onHud(String(e));
    }
  };

  const renderStatusBadge = (status: DriverUpdateItem["status"] | CatalogDriverItem["status"]) => {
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
    if (status === "not_found") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-black tracking-wider uppercase bg-white/10 text-slate-400 border border-white/15">
          <HelpCircle className="w-3 h-3" />
          {t("Not Found")}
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

  const renderClassIcon = (cls: string) => {
    if (cls === "Wi-Fi") return <Wifi className="w-3.5 h-3.5 text-[#00E5FF]" />;
    if (cls === "Bluetooth") return <Bluetooth className="w-3.5 h-3.5 text-indigo-400" />;
    return <Network className="w-3.5 h-3.5 text-emerald-400" />;
  };

  const filteredDrivers = (report?.driver_items ?? []).filter((d) => {
    if (filter === "updates") return d.status === "update_available";
    if (filter === "up_to_date") return d.status === "up_to_date";
    return true;
  });

  const grouped = filteredDrivers.reduce<Record<string, DriverUpdateItem[]>>((acc, item) => {
    if (!acc[item.category]) acc[item.category] = [];
    acc[item.category].push(item);
    return acc;
  }, {});

  const totalChecked = (report?.bios_items.length ?? 0) + (report?.driver_items.length ?? 0);
  const upToDateCount =
    (report?.bios_items.filter((i) => i.status === "up_to_date").length ?? 0) +
    (report?.driver_items.filter((i) => i.status === "up_to_date").length ?? 0);

  return (
    <div className="space-y-6">
      {/* Section 1: Microsoft Update Catalog (Official WHQL .cab) */}
      <div className="space-y-3">
        <div className="cyber-card p-4 flex flex-wrap items-center justify-between gap-4 border-[#00E5FF]/30">
          <div className="space-y-1 max-w-3xl">
            <div className="text-xs font-black tracking-[0.15em] uppercase text-[#00E5FF] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" />
              {t("Microsoft Update Catalog (Official WHQL .cab)")}
              {catalogReport && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-white/10 text-white">
                  {t("Updates Available")}: {catalogReport.updates_available}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {t("Queries official WHQL-signed drivers directly by PnP Hardware ID for Wi-Fi, Bluetooth, and Ethernet — newer than ASUS support pages. Downloads on-demand, verifies Authenticode signature, and installs via pnputil (1 UAC).")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
          {catalogUpdateItems.length >= 2 && (
            <button
              onClick={installAllCatalog}
              disabled={batchInstalling || Boolean(installingId) || catalogLoading}
              title={t("Downloading, verifying signatures, then installing all updates with a single admin approval")}
              className="px-3.5 py-2 rounded-xs bg-[#FF1744]/25 hover:bg-[#FF1744]/40 border border-[#FF1744]/60 text-xs font-black text-white flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_12px_rgba(255,23,68,0.25)]"
            >
              {batchInstalling ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              {batchInstalling
                ? t("Installing all... (1 UAC)")
                : t("Install All Updates ({n})", { n: catalogUpdateItems.length })}
            </button>
          )}
          <button
            onClick={() => loadCatalog()}
            disabled={catalogLoading || Boolean(installingId) || batchInstalling}
            className="px-3.5 py-2 rounded-xs bg-[#00E5FF]/15 hover:bg-[#00E5FF]/25 border border-[#00E5FF]/40 text-xs font-bold text-[#00E5FF] flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className={"w-3.5 h-3.5 " + (catalogLoading ? "animate-spin" : "")} />
            {catalogLoading ? t("Scanning Catalog...") : t("Scan Catalog")}
          </button>
          </div>
        </div>

        {catalogError && (
          <div className="cyber-card border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 font-mono">
            {catalogError}
          </div>
        )}

        {batchInstalling && (
          <div className="cyber-card border-[#FF1744]/40 bg-[#FF1744]/10 p-3.5 flex items-center gap-2 text-xs text-white font-bold">
            <RefreshCw className="w-4 h-4 animate-spin text-[#FF5252]" />
            <span>{t("Installing all... (1 UAC)")}</span>
            <span className="text-[10px] font-normal text-slate-300">
              {t("Downloading, verifying signatures, then installing all updates with a single admin approval")}
            </span>
          </div>
        )}

        {batchResult && !batchInstalling && (
          <div
            className={
              "cyber-card p-3.5 space-y-2 text-xs " +
              (batchResult.failed === 0
                ? "border-[#00E5FF]/40 bg-[#00E5FF]/10"
                : "border-amber-400/40 bg-amber-400/10")
            }
          >
            <div className="flex flex-wrap items-center gap-2 text-white font-bold">
              {batchResult.failed === 0 ? (
                <CheckCircle2 className="w-4 h-4 text-[#00E5FF]" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-300" />
              )}
              <span>{t("{ok}/{total} installed", { ok: batchResult.succeeded, total: batchResult.total })}</span>
              {batchResult.failed > 0 && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-amber-400/20 text-amber-200">
                  {t("{n} failed", { n: batchResult.failed })}
                </span>
              )}
              {batchResult.reboot_required && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-[#FF1744]/20 text-[#FF5252]">
                  {t("Reboot required to finish installation")}
                </span>
              )}
              {batchResult.realtek_power_reapplied && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-emerald-500/20 text-emerald-300">
                  {t("Realtek power-saving re-disabled")}
                </span>
              )}
            </div>
            {batchResult.results.length > 0 && (
              <ul className="space-y-1 font-mono text-[11px]">
                {batchResult.results.map((r) => (
                  <li key={r.update_id + r.title} className="flex flex-wrap items-start gap-2">
                    {r.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#00E5FF] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                    )}
                    <span className="text-slate-200">{r.title}</span>
                    <span className={r.ok ? "text-slate-400" : "text-amber-200"}>— {r.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {lastInstall && (
          <div className="cyber-card border-[#00E5FF]/40 bg-[#00E5FF]/10 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-white font-bold">
              <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
              <span>{lastInstall.message}</span>
              {lastInstall.signature_verified && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-[#00E5FF]/20 text-[#00E5FF]">
                  {t("WHQL Verified")}
                </span>
              )}
              {lastInstall.realtek_power_reapplied && (
                <span className="px-2 py-0.5 rounded-xs text-[10px] font-mono bg-emerald-500/20 text-emerald-300">
                  {t("Realtek power-saving re-disabled")}
                </span>
              )}
            </div>
            {lastInstall.signer_subject && (
              <div className="text-[10px] font-mono text-slate-300 truncate max-w-md" title={lastInstall.signer_subject}>
                {lastInstall.signer_subject}
              </div>
            )}
          </div>
        )}

        {catalogLoading && !catalogReport && (
          <div className="cyber-card p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin text-[#00E5FF]" />
            {t("Scanning Catalog...")}
          </div>
        )}

        {catalogReport && catalogReport.items.length === 0 && (
          <div className="cyber-card p-5 text-center text-xs text-slate-400">
            {t("No physical Wi-Fi, Ethernet, or Bluetooth adapters detected.")}
          </div>
        )}

        {catalogReport && catalogReport.items.length > 0 && (
          <div className="space-y-2">
            {catalogReport.items.map((item) => {
              const isBusy = installingId === item.catalog_update_id;
              const isBatchBusy = batchInstalling && item.status === "update_available";
              return (
                <div
                  key={item.hardware_id}
                  className="cyber-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:border-white/25 transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderClassIcon(item.device_class)}
                      <span className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded-xs bg-white/8 text-slate-300">
                        {item.device_class}
                      </span>
                      <span className="text-sm font-bold text-white">{item.device_name}</span>
                      {renderStatusBadge(item.status)}
                    </div>

                    <div className="text-[10px] font-mono text-slate-500 truncate" title={item.hardware_id}>
                      {item.hardware_id}
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400">
                      <span>
                        {t("Installed")}:{" "}
                        <strong className="text-slate-200">{item.installed_version || "-"}</strong>
                        {item.installed_date ? ` (${item.installed_date})` : ""}
                      </span>
                      <span>
                        {t("Catalog WHQL")}:{" "}
                        <strong className="text-[#00E5FF]">{item.catalog_version ?? "-"}</strong>
                        {item.catalog_date ? ` (${item.catalog_date})` : ""}
                      </span>
                      {item.catalog_size && <span>{item.catalog_size}</span>}
                    </div>

                    {item.is_realtek_lan && (
                      <div className="text-[10px] text-emerald-400/90">
                        • {t("Auto re-disables Realtek LAN Green Ethernet & Power Saving after install")}
                      </div>
                    )}
                  </div>

                  {item.catalog_update_id && (
                    <button
                      onClick={() => installCatalogItem(item)}
                      disabled={Boolean(installingId) || batchInstalling}
                      className={
                        "px-3 py-1.5 rounded-xs text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors disabled:opacity-50 " +
                        (item.status === "update_available"
                          ? "bg-[#FF1744]/20 hover:bg-[#FF1744]/35 border border-[#FF1744]/50 text-white"
                          : "bg-white/8 hover:bg-[#00E5FF]/20 border border-white/15 hover:border-[#00E5FF]/40 text-slate-200 hover:text-white")
                      }
                    >
                      {isBusy || isBatchBusy ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      )}
                      {isBusy
                        ? t("Installing...")
                        : isBatchBusy
                          ? t("Installing all... (1 UAC)")
                          : item.status === "update_available"
                          ? t("Verify & Install")
                          : t("Reinstall WHQL")}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Section 2: ASUS Official Driver & BIOS Checker */}
      {!isAsus ? (
        <div className="cyber-card p-6 text-center space-y-2">
          <Cpu className="w-8 h-8 text-slate-500 mx-auto" />
          <div className="text-base font-bold text-white">{t("ASUS Official Driver & BIOS Checker")}</div>
          <div className="text-xs text-slate-400">
            {t("This system is not detected as an ASUS laptop or ASUS motherboard.")}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="text-[11px] font-black tracking-[0.18em] uppercase text-slate-400 px-1">
            {t("ASUS Official Drivers & BIOS")}
          </div>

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
              onClick={() => loadUpdates()}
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
                onClick={() => loadUpdates()}
                className="px-3 py-1.5 rounded-xs bg-rose-500/20 hover:bg-rose-500/30 text-xs font-bold text-white cursor-pointer"
              >
                {t("Retry")}
              </button>
            </div>
          )}

          {/* BIOS Section (never auto-flashed) */}
          {report && report.bios_items.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="text-xs font-black tracking-[0.18em] uppercase text-slate-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#FF1744]" />
                  {t("BIOS & Firmware")}
                </div>
                <span className="text-[11px] text-amber-400/90">
                  {t("BIOS updates are never auto-flashed. Download and apply carefully with AC power connected.")}
                </span>
              </div>

              <div className="space-y-2">
                {report.bios_items.map((bios) => (
                  <div
                    key={bios.title + bios.latest_version}
                    className="cyber-card cyber-card-crimson p-4 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black text-white">{bios.title}</span>
                        {renderStatusBadge(bios.status)}
                      </div>
                      {bios.description && (
                        <p className="text-xs text-slate-400 leading-relaxed">{bios.description}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400 pt-0.5">
                        <span>
                          {t("Installed")}: <strong className="text-slate-200">{bios.local_version ?? "-"}</strong>
                        </span>
                        <span>
                          {t("Latest")}: <strong className="text-[#00E5FF]">{bios.latest_version}</strong>
                        </span>
                        {bios.release_date && <span>{bios.release_date}</span>}
                        {bios.file_size && <span>{bios.file_size}</span>}
                      </div>
                    </div>

                    <button
                      onClick={() => openDownload(bios)}
                      className="px-3.5 py-2 rounded-xs bg-[#FF1744]/20 hover:bg-[#FF1744]/35 border border-[#FF1744]/50 text-xs font-bold text-white flex items-center gap-2 cursor-pointer shrink-0 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {t("Download BIOS")}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Drivers Filter & Grouped List */}
          {report && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-black tracking-[0.18em] uppercase text-slate-300">
                  {t("Official Drivers")} ({filteredDrivers.length})
                </div>
                <div className="flex items-center gap-1.5">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "updates", label: "Updates Only" },
                      { id: "up_to_date", label: "Up to Date" },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setFilter(f.id)}
                      className={
                        "px-2.5 py-1 rounded-xs text-[11px] font-bold transition-colors cursor-pointer border " +
                        (filter === f.id
                          ? "bg-[#FF1744]/20 border-[#FF1744]/50 text-white"
                          : "bg-white/5 border-white/10 text-slate-400 hover:text-white")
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
                      <div className="text-[11px] font-bold tracking-[0.15em] uppercase text-[#00E5FF] px-1">
                        {category}
                      </div>
                      <div className="space-y-1.5">
                        {items.map((drv) => (
                          <div
                            key={drv.category + drv.title}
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
      )}
    </div>
  );
}
