import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bluetooth, Gamepad2, Keyboard, Plus, RefreshCw, Trash2, Usb } from "lucide-react";
import { KeyboardCtlConfig, KeyboardDeviceInfo, MsiEffect, MsiKeyboardStatus } from "../types";
import { useI18n } from "../i18n";

interface Props {
  onHud: (msg: string) => void;
}

const REMAP_KEYS = [
  "CapsLock", "Ctrl", "RightAlt", "RightCtrl", "Insert", "Delete",
  "Home", "End", "PageUp", "PageDown", "ScrollLock", "Pause",
  "Escape", "Tab", "F13", "F14", "F15", "F16",
];

const MACRO_TRIGGERS = [
  "F13", "F14", "F15", "F16", "F17", "F18", "F19", "F20",
  "1", "2", "3", "4", "5", "6", "7", "8", "9",
];

const modes: Record<MsiEffect, string> = {
  overlap: "Overlap / Rainbow", static: "Static", breathing: "Breathing",
  wave: "Wave", radar: "Radar", whirlpool: "Whirlpool", horizon: "Horizon",
  ripple: "Ripple", reactive: "Reactive", off: "Off",
};

function MsiCard({ status, onHud }: Props & { status: MsiKeyboardStatus }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState({
    effect: status.effect,
    color: status.color ? "#" + status.color.map(v => v.toString(16).padStart(2, "0")).join("") : "#00e5ff",
    brightness: status.brightness ?? 5,
    speed: status.speed ?? 2,
  });
  const [error, setError] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const sequence = useRef(0);
  const queue = useRef(Promise.resolve());
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    sequence.current++;
  }, []);

  function apply(change: Partial<typeof draft>, delay = 0) {
    const next = { ...draft, ...change };
    setDraft(next);
    setError(false);
    const ticket = ++sequence.current;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      queue.current = queue.current.then(async () => {
        if (ticket !== sequence.current) return;
        const { effect, color, brightness, speed } = next;
        const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
        try {
          await invoke<MsiKeyboardStatus>("set_msi_keyboard_rgb", {
            effect, r, g, b, save: true,
            brightness: effect === "overlap" || effect === "breathing" ? brightness : null,
            speed: effect === "breathing" ? speed : null,
          });
          if (ticket === sequence.current) onHud(t("MSI lighting applied"));
        } catch {
          if (ticket !== sequence.current) return;
          setError(true);
          onHud(t("Could not apply MSI lighting"));
        }
      });
    }, delay);
  }

  const button = (active: boolean) => "rounded-xs border px-3 py-1.5 font-bold " +
    (active ? "border-[#00E5FF]/50 bg-[#00E5FF]/10 text-[#00E5FF]"
      : "border-white/10 bg-white/5 text-slate-300 hover:border-white/30");
  return (
    <section className="cyber-card p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-bold tracking-widest uppercase text-white">{t("MSI Vigor RGB")}</h3>
        <span className="border border-[#00E5FF]/30 px-2 py-1 text-[#00E5FF]">{status.model}</span>
        <span className="font-mono text-slate-400">VID_{status.vid}:PID_{status.pid}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(modes) as MsiEffect[]).map(effect => (
          <button key={effect} aria-pressed={draft.effect === effect} className={button(draft.effect === effect)}
            onClick={() => apply({ effect })}>{t(modes[effect])}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-slate-300">
        <label className="flex items-center gap-2">
          {t("Color")}
          <input type="color" disabled={draft.effect !== "static"} className="disabled:opacity-30"
            value={draft.color} onChange={e => apply({ color: e.target.value }, 200)} />
        </label>
        {(draft.effect === "overlap" || draft.effect === "breathing") && (
          <label className="flex items-center gap-2">
            {t("Brightness")}
            <input type="range" min={1} max={5} step={1} value={draft.brightness}
              className="accent-[#00E5FF]" onChange={e => apply({ brightness: +e.target.value }, 200)} />
            {draft.brightness * 20}%
          </label>
        )}
        {draft.effect === "breathing" && (
          <div className="flex items-center gap-2">
            {t("Effect Speed")}
            {["Slow", "Medium", "Fast"].map((label, i) => (
              <button key={label} className={button(draft.speed === i + 1)} aria-pressed={draft.speed === i + 1}
                onClick={() => apply({ speed: i + 1 })}>{t(label)}</button>
            ))}
          </div>
        )}
      </div>
      {error && <p role="alert" className="text-red-400">{t("Could not apply MSI lighting")}</p>}
    </section>
  );
}

export function KeyboardTab({ onHud }: Props) {
  const { t } = useI18n();
  const [msiStatus, setMsiStatus] = useState<MsiKeyboardStatus | null>(null);
  const [devices, setDevices] = useState<KeyboardDeviceInfo[]>([]);
  const [cfg, setCfg] = useState<KeyboardCtlConfig>({
    win_key_lock: false,
    caps_lock_mode: "normal",
    remaps: [],
    macros: [],
  });
  const [loading, setLoading] = useState(false);

  const [fromKey, setFromKey] = useState("Insert");
  const [toKey, setToKey] = useState("Delete");

  const [macroName, setMacroName] = useState("");
  const [macroTrigger, setMacroTrigger] = useState("1");
  const [macroCtrl, setMacroCtrl] = useState(true);
  const [macroAlt, setMacroAlt] = useState(true);
  const [macroText, setMacroText] = useState("");

  const refresh = async () => {
    setLoading(true);
    const msi = invoke<MsiKeyboardStatus>("get_msi_keyboard_status")
      .then(setMsiStatus)
      .catch(() => setMsiStatus(null));
    try {
      const [devs, curCfg] = await Promise.all([
        invoke<KeyboardDeviceInfo[]>("get_keyboard_devices"),
        invoke<KeyboardCtlConfig>("get_keyboard_ctl_config"),
      ]);
      setDevices(devs);
      setCfg(curCfg);
    } catch (e) {
      onHud(t("Keyboard Error: ") + String(e));
    } finally {
      await msi;
      setLoading(false);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const saveCfg = async (next: KeyboardCtlConfig, msg?: string) => {
    setCfg(next);
    try {
      const saved = await invoke<KeyboardCtlConfig>("set_keyboard_ctl_config", { cfg: next });
      setCfg(saved);
      if (msg) onHud(msg);
    } catch (e) {
      onHud(t("Keyboard Error: ") + String(e));
    }
  };

  const hookActive =
    cfg.win_key_lock ||
    cfg.caps_lock_mode !== "normal" ||
    cfg.remaps.some((r) => r.enabled) ||
    cfg.macros.some((m) => m.enabled && m.text.length > 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-black tracking-wider uppercase text-white flex items-center gap-2">
            <Keyboard className="w-5 h-5 text-[#00E5FF]" />
            {t("Universal Keyboard Control")}
          </h2>
          <p className="text-xs text-slate-400">
            {t("Bluetooth & USB keyboard detection, Gaming Mode, OS-level key remapping & hotkey macros")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={
              "px-2.5 py-1 text-[11px] font-mono font-bold rounded-xs border " +
              (hookActive
                ? "border-[#00E5FF]/40 bg-[#00E5FF]/10 text-[#00E5FF]"
                : "border-white/15 bg-white/5 text-slate-400")
            }
          >
            {hookActive ? t("HOOK ACTIVE") : t("HOOK STANDBY")}
          </span>
          <button
            onClick={refresh}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-bold uppercase tracking-wider rounded-xs border border-white/15 bg-white/5 hover:bg-white/10 text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={"w-3.5 h-3.5 " + (loading ? "animate-spin" : "")} />
            {t("Refresh")}
          </button>
        </div>
      </div>

      {msiStatus?.connected && <MsiCard key={msiStatus.pid} status={msiStatus} onHud={onHud} />}

      {/* Connected BT & USB Keyboards */}
      <div className="cyber-card p-4 space-y-3">
        <div className="text-xs font-bold tracking-widest uppercase text-slate-400">
          {t("Connected Keyboards")} ({devices.length})
        </div>
        {devices.length === 0 ? (
          <div className="text-xs text-slate-500 py-2">
            {t("No external Bluetooth or USB keyboards detected (OS-level Gaming Mode & remapping still works on built-in keyboard)")}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {devices.map((d) => (
              <div
                key={d.instance_id}
                className="p-3 rounded-xs border border-white/10 bg-white/5 flex items-center justify-between"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {d.connection_type === "bluetooth" ? (
                    <Bluetooth className="w-4 h-4 text-[#00E5FF] shrink-0" />
                  ) : (
                    <Usb className="w-4 h-4 text-slate-300 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{d.name}</div>
                    <div className="text-[10px] font-mono text-slate-500 uppercase">
                      {d.connection_type === "bluetooth" ? t("Bluetooth") : "USB HID"}
                    </div>
                  </div>
                </div>
                {d.battery_pct !== null && (
                  <span className="px-2 py-0.5 text-xs font-mono font-bold rounded-xs bg-[#22C55E]/20 text-[#22C55E] shrink-0">
                    {d.battery_pct}%
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Gaming Mode */}
      <div className="cyber-card p-4 space-y-4">
        <div className="text-xs font-bold tracking-widest uppercase text-slate-400 flex items-center gap-2">
          <Gamepad2 className="w-4 h-4 text-[#FF1744]" />
          {t("Gaming Mode")}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div className="p-3 rounded-xs border border-white/10 bg-white/5 flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-white">{t("Windows Key Lock")}</div>
              <div className="text-[11px] text-slate-400">{t("Block Left & Right Win keys while gaming")}</div>
            </div>
            <button
              onClick={() =>
                saveCfg(
                  { ...cfg, win_key_lock: !cfg.win_key_lock },
                  !cfg.win_key_lock ? t("Win Key Lock enabled") : t("Win Key Lock disabled")
                )
              }
              className={
                "px-3 py-1.5 text-xs font-bold rounded-xs border cursor-pointer " +
                (cfg.win_key_lock
                  ? "bg-[#FF1744]/25 border-[#FF1744] text-white"
                  : "bg-white/5 border-white/15 text-slate-400")
              }
            >
              {cfg.win_key_lock ? "ON" : "OFF"}
            </button>
          </div>

          <div className="p-3 rounded-xs border border-white/10 bg-white/5 space-y-2">
            <div className="text-xs font-bold text-white">{t("CapsLock Behavior")}</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "normal", label: "Normal" },
                  { id: "disable", label: "Disable" },
                  { id: "ctrl", label: "→ Left Ctrl" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => saveCfg({ ...cfg, caps_lock_mode: m.id }, t("CapsLock mode updated"))}
                  className={
                    "py-1 text-[11px] font-bold rounded-xs border cursor-pointer " +
                    (cfg.caps_lock_mode === m.id
                      ? "bg-[#00E5FF]/20 border-[#00E5FF] text-white"
                      : "bg-white/5 border-white/10 text-slate-400")
                  }
                >
                  {t(m.label)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Custom Key Remapping & Hotkey Macros */}
      <div className="grid grid-cols-2 gap-4">
        {/* Key Remapping */}
        <div className="cyber-card p-4 space-y-3">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400">{t("Custom Key Remapping")}</div>
          <div className="flex items-center gap-2">
            <select
              value={fromKey}
              onChange={(e) => setFromKey(e.target.value)}
              className="flex-1 bg-black/50 border border-white/15 rounded-xs px-2 py-1.5 text-xs text-white"
            >
              {REMAP_KEYS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
            <span className="text-xs text-slate-400">→</span>
            <select
              value={toKey}
              onChange={(e) => setToKey(e.target.value)}
              className="flex-1 bg-black/50 border border-white/15 rounded-xs px-2 py-1.5 text-xs text-white"
            >
              {REMAP_KEYS.map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
            <button
              onClick={() => {
                if (fromKey === toKey) return;
                const next = {
                  ...cfg,
                  remaps: [
                    ...cfg.remaps,
                    { id: String(Date.now()), from_key: fromKey, to_key: toKey, enabled: true },
                  ],
                };
                saveCfg(next, t("Key remap added"));
              }}
              className="px-2.5 py-1.5 bg-[#00E5FF]/20 border border-[#00E5FF] text-[#00E5FF] rounded-xs text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {t("Add")}
            </button>
          </div>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {cfg.remaps.map((r) => (
              <div key={r.id} className="flex items-center justify-between px-2.5 py-1.5 bg-white/5 border border-white/10 rounded-xs text-xs">
                <span className="font-mono text-white">
                  {r.from_key} <span className="text-[#00E5FF]">→</span> {r.to_key}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() =>
                      saveCfg({
                        ...cfg,
                        remaps: cfg.remaps.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)),
                      })
                    }
                    className={
                      "px-2 py-0.5 text-[10px] font-bold rounded-xs border cursor-pointer " +
                      (r.enabled ? "border-[#00E5FF] text-[#00E5FF]" : "border-white/15 text-slate-500")
                    }
                  >
                    {r.enabled ? "ON" : "OFF"}
                  </button>
                  <button
                    onClick={() =>
                      saveCfg({ ...cfg, remaps: cfg.remaps.filter((x) => x.id !== r.id) }, t("Remap removed"))
                    }
                    className="text-slate-500 hover:text-[#FF1744] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Hotkey Macros */}
        <div className="cyber-card p-4 space-y-3">
          <div className="text-xs font-bold tracking-widest uppercase text-slate-400">{t("Hotkey Text Macros")}</div>
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={macroName}
                onChange={(e) => setMacroName(e.target.value)}
                placeholder={t("Macro label")}
                className="flex-1 bg-black/50 border border-white/15 rounded-xs px-2 py-1 text-xs text-white"
              />
              <select
                value={macroTrigger}
                onChange={(e) => setMacroTrigger(e.target.value)}
                className="w-20 bg-black/50 border border-white/15 rounded-xs px-2 py-1 text-xs text-white"
              >
                {MACRO_TRIGGERS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
              <label className="flex items-center gap-1 text-[11px] text-slate-300">
                <input type="checkbox" checked={macroCtrl} onChange={(e) => setMacroCtrl(e.target.checked)} />
                Ctrl
              </label>
              <label className="flex items-center gap-1 text-[11px] text-slate-300">
                <input type="checkbox" checked={macroAlt} onChange={(e) => setMacroAlt(e.target.checked)} />
                Alt
              </label>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={macroText}
                onChange={(e) => setMacroText(e.target.value)}
                placeholder={t("Text to type when triggered...")}
                className="flex-1 bg-black/50 border border-white/15 rounded-xs px-2 py-1.5 text-xs text-white"
              />
              <button
                onClick={() => {
                  if (!macroText.trim()) return;
                  const next = {
                    ...cfg,
                    macros: [
                      ...cfg.macros,
                      {
                        id: String(Date.now()),
                        name: macroName.trim() || "Macro",
                        trigger_key: macroTrigger,
                        require_ctrl: macroCtrl,
                        require_alt: macroAlt,
                        text: macroText,
                        enabled: true,
                      },
                    ],
                  };
                  setMacroName("");
                  setMacroText("");
                  saveCfg(next, t("Hotkey macro added"));
                }}
                className="px-2.5 py-1.5 bg-[#FF1744]/20 border border-[#FF1744] text-[#FF1744] rounded-xs text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                {t("Add")}
              </button>
            </div>
          </div>
          <div className="space-y-1.5 max-h-32 overflow-y-auto">
            {cfg.macros.map((m) => (
              <div key={m.id} className="flex items-center justify-between px-2.5 py-1.5 bg-white/5 border border-white/10 rounded-xs text-xs gap-2">
                <div className="min-w-0">
                  <span className="font-bold text-white">{m.name}</span>
                  <span className="ml-2 font-mono text-[10px] text-[#FF1744]">
                    {(m.require_ctrl ? "Ctrl+" : "") + (m.require_alt ? "Alt+" : "") + m.trigger_key}
                  </span>
                  <div className="text-[10px] text-slate-400 truncate">{m.text}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() =>
                      saveCfg({
                        ...cfg,
                        macros: cfg.macros.map((x) => (x.id === m.id ? { ...x, enabled: !x.enabled } : x)),
                      })
                    }
                    className={
                      "px-2 py-0.5 text-[10px] font-bold rounded-xs border cursor-pointer " +
                      (m.enabled ? "border-[#FF1744] text-[#FF1744]" : "border-white/15 text-slate-500")
                    }
                  >
                    {m.enabled ? "ON" : "OFF"}
                  </button>
                  <button
                    onClick={() =>
                      saveCfg({ ...cfg, macros: cfg.macros.filter((x) => x.id !== m.id) }, t("Macro removed"))
                    }
                    className="text-slate-500 hover:text-[#FF1744] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
