import { useCallback, useEffect, useState } from "react";
import { DownloadCloud, RefreshCw, Rocket } from "lucide-react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useI18n } from "../i18n";

const AUTO_KEY = "scar-command.autoUpdateCheck";

export function readAutoUpdatePref(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== "off";
  } catch {
    return true;
  }
}

type Phase = "idle" | "checking" | "uptodate" | "available" | "downloading" | "ready" | "error";

type Msg = { key: string; vars?: Record<string, string | number>; extra?: string; date?: string; err?: string };

export function UpdateCard({ autoCheckOnLaunch }: { autoCheckOnLaunch: boolean }) {
  const { t } = useI18n();
  const [version, setVersion] = useState("1.0.0");
  const [phase, setPhase] = useState<Phase>("idle");
  const [msg, setMsg] = useState<Msg>({ key: "Not checked yet." });
  const [update, setUpdate] = useState<Update | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [auto, setAuto] = useState(readAutoUpdatePref);

  useEffect(() => {
    import("@tauri-apps/api/app")
      .then((m) => m.getVersion())
      .then(setVersion)
      .catch(() => {});
  }, []);

  const checkNow = useCallback(async (silent: boolean) => {
    setPhase("checking");
    setMsg({ key: "Checking for updates..." });
    try {
      const found = await check();
      if (found) {
        setUpdate(found);
        setPhase("available");
        setMsg({ key: "New version v{v} available", vars: { v: found.version }, date: found.date ? found.date.slice(0, 10) : undefined });
      } else {
        setUpdate(null);
        setPhase("uptodate");
        setMsg({ key: "You're on the latest version." });
      }
    } catch (e) {
      setPhase("error");
      setMsg({ key: silent ? "Automatic update check failed: " : "Update check failed: ", err: String(e), extra: " (check your internet connection and the GitHub Releases repository setting)" });
    }
  }, []);

  useEffect(() => {
    if (autoCheckOnLaunch && readAutoUpdatePref()) {
      void checkNow(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const installNow = async () => {
    if (!update) return;
    setPhase("downloading");
    setProgress(0);
    setMsg({ key: "Downloading v{v}...", vars: { v: update.version } });
    try {
      let total = 0;
      let got = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") {
          total = ev.data.contentLength ?? 0;
        } else if (ev.event === "Progress") {
          got += ev.data.chunkLength;
          setProgress(total > 0 ? Math.min(100, Math.round((got / total) * 100)) : null);
        } else if (ev.event === "Finished") {
          setProgress(100);
        }
      });
      setPhase("ready");
      setMsg({ key: "Installed. Restarting..." });
      await relaunch();
    } catch (e) {
      setPhase("error");
      setMsg({ key: "Update installation failed: ", err: String(e) });
    }
  };

  const busy = phase === "checking" || phase === "downloading";

  return (
    <div className="cyber-card p-5 space-y-4">
      <div className="flex items-center gap-2">
        <DownloadCloud className="w-4 h-4 text-[#00E5FF]" />
        <h2 className="text-sm font-black tracking-wider uppercase text-white">{t("Software Update")}</h2>
      </div>

      <div className="flex items-center justify-between text-xs font-mono">
        <span className="text-slate-400">{t("Current version")}</span>
        <span className="text-white font-bold">v{version}</span>
      </div>

      <div
        className={
          "text-xs px-3 py-2 rounded-xs border " +
          (phase === "error"
            ? "border-amber-400/50 text-amber-300 bg-amber-500/10"
            : phase === "available" || phase === "ready"
            ? "border-[#FF1744]/50 text-white bg-[#FF1744]/10"
            : "border-white/10 text-slate-300 bg-white/5")
        }
      >
        {t(msg.key, msg.vars)}
        {msg.err ?? ""}
        {msg.date ? " (" + msg.date + ")" : ""}
        {msg.extra ? t(msg.extra) : ""}
      </div>

      {phase === "downloading" && (
        <div className="w-full h-2 bg-black/60 border border-white/10 rounded-xs overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#FF1744] to-[#00E5FF] transition-all"
            style={{ width: (progress ?? 30) + "%" }}
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        <button
          onClick={() => checkNow(false)}
          disabled={busy}
          className="px-4 py-2 text-xs font-black tracking-wider uppercase rounded-xs border border-[#00E5FF]/60 text-[#00E5FF] hover:bg-[#00E5FF]/10 disabled:opacity-40 cursor-pointer flex items-center gap-2"
        >
          <RefreshCw className={"w-3.5 h-3.5 " + (phase === "checking" ? "animate-spin" : "")} />
          {t("Check for updates")}
        </button>
        {(phase === "available" || (phase === "error" && update)) && (
          <button
            onClick={installNow}
            className="px-4 py-2 text-xs font-black tracking-wider uppercase rounded-xs bg-[#FF1744] hover:bg-[#ff2e55] text-white cursor-pointer flex items-center gap-2 shadow-[0_0_20px_rgba(255,23,68,0.35)]"
          >
            <Rocket className="w-3.5 h-3.5" />
            {t("Update now & restart")}
          </button>
        )}
      </div>

      <label className="flex items-center justify-between py-2 border-t border-white/10 cursor-pointer">
        <div>
          <div className="text-sm font-semibold text-white">{t("Check for updates automatically on launch")}</div>
          <div className="text-xs text-slate-400">{t("Checks GitHub Releases for a new version when the app starts (default ON)")}</div>
        </div>
        <input
          type="checkbox"
          checked={auto}
          onChange={(e) => {
            setAuto(e.target.checked);
            try {
              localStorage.setItem(AUTO_KEY, e.target.checked ? "on" : "off");
            } catch {}
          }}
          className="w-4 h-4 accent-[#00E5FF]"
        />
      </label>

      <div className="text-[11px] text-slate-500 font-mono">
        {t("Only GitHub Releases installers that pass signature verification (minisign) are applied.")}
      </div>
    </div>
  );
}
