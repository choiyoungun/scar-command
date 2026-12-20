import { HardDrive, KeyRound, Lock, Play, ShieldCheck, Unlock } from "lucide-react";
import { AppConfig, KeystoneStatus, VaultStatus } from "../types";
import { useI18n } from "../i18n";

interface Props {
  config: AppConfig;
  status: KeystoneStatus | null;
  vault: VaultStatus | null;
  onUpdateConfig: (next: AppConfig) => void;
  onRegisterUid: () => void;
  onTestAction: (kind: "insert" | "remove") => void;
  onVaultCreate: () => void;
  onVaultMount: () => void;
  onVaultUnmount: () => void;
}

export function KeystoneTab({
  config,
  status,
  vault,
  onUpdateConfig,
  onRegisterUid,
  onTestAction,
  onVaultCreate,
  onVaultMount,
  onVaultUnmount,
}: Props) {
  const { t } = useI18n();
  const ks = config.keystone;
  const setKs = (patch: Partial<typeof ks>) =>
    onUpdateConfig({ ...config, keystone: { ...ks, ...patch } });
  const setIns = (patch: Partial<typeof ks.insert_actions>) =>
    setKs({ insert_actions: { ...ks.insert_actions, ...patch } });
  const setRem = (patch: Partial<typeof ks.remove_actions>) =>
    setKs({ remove_actions: { ...ks.remove_actions, ...patch } });

  const unsupported = status !== null && !status.reader_name;

  return (
    <div className="space-y-4">
      {unsupported && (
        <div className="cyber-card p-4 border-amber-400/40 flex items-start gap-3">
          <KeyRound className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="text-sm font-black tracking-wider text-amber-300">{t("NFC KEY · Unsupported")}</div>
            <div className="text-xs text-slate-300 mt-1">{t("This device has no NFC Keystone reader, so NFC Key features were disabled automatically.")}</div>
          </div>
        </div>
      )}
      <fieldset disabled={unsupported} className={"space-y-4 min-w-0 border-0 p-0 m-0 " + (unsupported ? "opacity-40 pointer-events-none select-none" : "")}>
      {/* Top Hero: NFC Reader & UID Binding */}
      <div className={"cyber-card p-5 flex items-center justify-between gap-4 " + (status?.present ? "cyber-card-crimson" : "cyber-card-cyan")}>
        <div className="flex items-center gap-4">
          <div className={"w-14 h-14 rounded-sm flex items-center justify-center border " + (status?.present ? "bg-[#FF1744]/20 border-[#FF1744]" : "bg-slate-900 border-white/15")}>
            <KeyRound className={"w-7 h-7 " + (status?.present ? "text-[#FF1744]" : "text-slate-500")} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-black tracking-wider uppercase text-white">
                {t("NFC KEY (KEYSTONE II COMPATIBLE)")} — {status?.present ? t("INSERTED") : t("REMOVED")}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 bg-white/10 text-[#00E5FF] rounded-xs">
                {status?.reader_name ?? "Microsoft IFD 0"}
              </span>
            </div>
            <div className="text-xs font-mono text-slate-300 mt-1">
              {t("Live UID:")} <span className="text-[#00E5FF] font-bold">{status?.uid ?? t("None")}</span>
              {" · "}
              {t("Registered:")} <span className="text-[#FF1744] font-bold">{ks.registered_uid ?? t("Any NFC key")}</span>
            </div>
            <div className="flex items-center gap-4 mt-2 text-xs text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={ks.enabled} onChange={(e) => setKs({ enabled: e.target.checked })} className="accent-[#FF1744]" />
                <span>{t("Enable automatic NFC Key actions")}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ks.restrict_to_registered_uid}
                  onChange={(e) => setKs({ restrict_to_registered_uid: e.target.checked })}
                  className="accent-[#00E5FF]"
                />
                <span>{t("Allow only my registered NFC Key UID")}</span>
              </label>
            </div>
          </div>
        </div>
        <button
          onClick={onRegisterUid}
          className="px-4 py-2.5 bg-[#FF1744] hover:bg-[#ff2e55] text-white text-xs font-black tracking-wider uppercase rounded-xs flex items-center gap-2 cursor-pointer shrink-0"
        >
          <ShieldCheck className="w-4 h-4" /> {t("Bind Current UID")}
        </button>
      </div>

      {/* Shadow Vault VHDX Panel */}
      <div className="cyber-card p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <HardDrive className={"w-6 h-6 " + (vault?.mounted ? "text-[#00E5FF]" : "text-slate-400")} />
          <div>
            <div className="text-xs font-black tracking-wider uppercase text-white flex items-center gap-2">
              {t("Shadow Vault (hidden virtual VHDX drive)")}
              <span className={"text-[10px] font-mono px-1.5 py-0.5 rounded-xs " + (vault?.mounted ? "bg-[#00E5FF]/20 text-[#00E5FF]" : "bg-white/10 text-slate-400")}>
                {vault?.mounted ? t("MOUNTED") + ` (${vault.drive_letter}:)` : vault?.exists ? t("LOCKED / HIDDEN") : t("NOT CREATED")}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 mt-0.5">
              {vault?.path ?? "%LOCALAPPDATA%\\ScarCommand\\ShadowVault.vhdx"} {t("(Mounting/creating requires Windows UAC administrator approval)")}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {!vault?.exists && (
            <button onClick={onVaultCreate} className="px-3 py-1.5 bg-[#00E5FF]/20 border border-[#00E5FF] text-white text-xs font-bold rounded-xs cursor-pointer">
              {t("Create 2GB Vault")}
            </button>
          )}
          <button onClick={onVaultMount} className="px-3 py-1.5 bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer">
            <Unlock className="w-3.5 h-3.5 text-[#00E5FF]" /> {t("Mount")}
          </button>
          <button onClick={onVaultUnmount} className="px-3 py-1.5 bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold rounded-xs flex items-center gap-1 cursor-pointer">
            <Lock className="w-3.5 h-3.5 text-[#FF1744]" /> {t("Unmount")}
          </button>
        </div>
      </div>

      {/* Split Insert & Remove Action Toggles */}
      <div className="grid grid-cols-2 gap-4">
        {/* Insert Actions */}
        <div className="cyber-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="text-xs font-black tracking-widest uppercase text-[#00E5FF]">{t("On NFC Key Insert")}</span>
            <button onClick={() => onTestAction("insert")} className="text-[11px] px-2 py-0.5 bg-white/10 hover:bg-white/20 rounded-xs flex items-center gap-1 cursor-pointer">
              <Play className="w-3 h-3" /> {t("Test")}
            </button>
          </div>

          <label className="flex items-center justify-between text-xs text-slate-200">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={ks.insert_actions.switch_perf_mode} onChange={(e) => setIns({ switch_perf_mode: e.target.checked })} />
              {t("Auto-switch performance mode")}
            </span>
            <select
              value={ks.insert_actions.perf_mode}
              onChange={(e) => setIns({ perf_mode: Number(e.target.value) })}
              className="bg-[#0B0D14] border border-white/15 rounded-xs px-2 py-0.5 text-xs"
            >
              <option value={1}>{t("Turbo")}</option>
              <option value={0}>{t("Balanced")}</option>
              <option value={2}>{t("Silent")}</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-slate-200">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={ks.insert_actions.switch_aura} onChange={(e) => setIns({ switch_aura: e.target.checked })} />
              {t("Apply RGB lighting preset")}
            </span>
            <select
              value={ks.insert_actions.aura_mode}
              onChange={(e) => setIns({ aura_mode: e.target.value })}
              className="bg-[#0B0D14] border border-white/15 rounded-xs px-2 py-0.5 text-xs"
            >
              <option value="rainbow">{t("Rainbow")}</option>
              <option value="static">{t("Static")}</option>
              <option value="breathing">{t("Breathing")}</option>
              <option value="color_cycle">{t("Color Cycle")}</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.insert_actions.mount_shadow_vault} onChange={(e) => setIns({ mount_shadow_vault: e.target.checked })} />
            {t("Auto-mount Shadow Vault virtual drive")}
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.insert_actions.open_vault_explorer} onChange={(e) => setIns({ open_vault_explorer: e.target.checked })} />
            {t("Open Explorer after mounting")}
          </label>

          <div className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input type="checkbox" checked={ks.insert_actions.launch_app} onChange={(e) => setIns({ launch_app: e.target.checked })} />
              {t("Auto-launch app/script")}
            </label>
            <input
              type="text"
              placeholder={t("e.g. C:\\Program Files\\Steam\\steam.exe")}
              value={ks.insert_actions.launch_app_path}
              onChange={(e) => setIns({ launch_app_path: e.target.value })}
              className="w-full bg-[#08090D] border border-white/15 rounded-xs px-2.5 py-1 text-xs font-mono text-slate-200"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.insert_actions.show_hud} onChange={(e) => setIns({ show_hud: e.target.checked })} />
            {t("Show gaming HUD notification")}
          </label>
        </div>

        {/* Remove Actions */}
        <div className="cyber-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-white/10 pb-2">
            <span className="text-xs font-black tracking-widest uppercase text-[#FF1744]">{t("On NFC Key Remove")}</span>
            <button onClick={() => onTestAction("remove")} className="text-[11px] px-2 py-0.5 bg-white/10 hover:bg-white/20 rounded-xs flex items-center gap-1 cursor-pointer">
              <Play className="w-3 h-3" /> {t("Test")}
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.remove_actions.unmount_shadow_vault} onChange={(e) => setRem({ unmount_shadow_vault: e.target.checked })} />
            {t("Lock & hide Shadow Vault immediately (Unmount)")}
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.remove_actions.lock_workstation} onChange={(e) => setRem({ lock_workstation: e.target.checked })} />
            {t("Lock Windows immediately (LockWorkStation)")}
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.remove_actions.minimize_all_windows} onChange={(e) => setRem({ minimize_all_windows: e.target.checked })} />
            {t("Minimize all windows (Stealth mode)")}
          </label>

          <label className="flex items-center justify-between text-xs text-slate-200">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={ks.remove_actions.switch_perf_mode} onChange={(e) => setRem({ switch_perf_mode: e.target.checked })} />
              {t("Switch performance mode")}
            </span>
            <select
              value={ks.remove_actions.perf_mode}
              onChange={(e) => setRem({ perf_mode: Number(e.target.value) })}
              className="bg-[#0B0D14] border border-white/15 rounded-xs px-2 py-0.5 text-xs"
            >
              <option value={2}>{t("Silent")}</option>
              <option value={0}>{t("Balanced")}</option>
              <option value={1}>{t("Turbo")}</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-slate-200">
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={ks.remove_actions.dim_or_off_aura} onChange={(e) => setRem({ dim_or_off_aura: e.target.checked })} />
              {t("Turn off / dim RGB lighting")}
            </span>
            <select
              value={ks.remove_actions.aura_brightness}
              onChange={(e) => setRem({ aura_brightness: Number(e.target.value) })}
              className="bg-[#0B0D14] border border-white/15 rounded-xs px-2 py-0.5 text-xs"
            >
              <option value={0}>{t("Off (0%)")}</option>
              <option value={1}>{t("Dim (33%)")}</option>
            </select>
          </label>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input type="checkbox" checked={ks.remove_actions.show_hud} onChange={(e) => setRem({ show_hud: e.target.checked })} />
            {t("Show gaming HUD notification")}
          </label>
        </div>
      </div>
      </fieldset>
    </div>
  );
}
