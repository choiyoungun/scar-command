import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { AmdRgb, AmdSample, AmdSetting } from "../types";

const modes = ["Off", "Static", "Breathing", "Flashing", "Spectrum Cycle", "Rainbow"];
const button = "rounded-sm border border-white/15 px-3 py-2 text-xs font-bold hover:border-[#00E5FF] disabled:opacity-40";
const title = "text-sm font-black uppercase tracking-wider text-white";
const unit = (n: number | null, suffix: string) => n == null ? "—" : n + suffix;

function Lighting() {
  const { t } = useI18n();
  const [draft, setDraft] = useState<AmdRgb>();
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const queue = useRef(Promise.resolve());
  const revision = useRef(0);

  useEffect(() => {
    let active = true;
    invoke<AmdRgb>("get_amd_gpu_rgb").then(data => {
      if (active) setDraft(data);
    }).catch(e => { if (active) setStatus(String(e)); });
    return () => { active = false; window.clearTimeout(timer.current); };
  }, []);

  function update(rgb: AmdRgb, save = false) {
    setDraft(rgb);
    setStatus("");
    window.clearTimeout(timer.current);
    const id = ++revision.current;
    if (save) setSaving(true);
    const send = () => {
      queue.current = queue.current.then(async () => {
        if (revision.current !== id) return;
        try {
          await invoke("set_amd_gpu_rgb", { rgb, save });
          if (revision.current === id) setStatus(save ? "Saved to device" : "Applied");
        } catch (e) {
          if (revision.current === id) setStatus(String(e));
        } finally {
          if (save) setSaving(false);
        }
      });
    };
    if (save) send();
    else timer.current = window.setTimeout(send, 220);
  }

  function color(hex: string) {
    if (!draft) return;
    const n = parseInt(hex.slice(1), 16);
    update({ ...draft, color: [n >> 16, (n >> 8) & 255, n & 255] });
  }

  return (
    <section className="cyber-card p-4 space-y-3">
      <h3 className={title}>{t("ASUS GPU Aura RGB")}</h3>
      {draft && <fieldset disabled={saving} className="space-y-3">
        <div className="grid grid-cols-3 gap-2">
          {modes.map((label, mode) => (
            <button key={label} aria-pressed={mode === draft.mode}
              className={button + (mode === draft.mode ? " cyber-card-crimson bg-[#FF1744]/20 text-white" : "")}
              onClick={() => update({ ...draft, mode })}>{t(label)}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {draft.mode >= 1 && draft.mode <= 3 && <>
            <input type="color" aria-label={t("LED color")} className="cursor-pointer bg-transparent"
              value={"#" + draft.color.map(v => v.toString(16).padStart(2, "0")).join("")}
              onChange={e => color(e.target.value)} />
            {["#ff1744", "#ff9500", "#38ff91", "#00e5ff", "#955cff", "#ffffff"].map(hex =>
              <button key={hex} aria-label={hex} className="h-5 w-5 rounded-full" style={{ background: hex }}
                onClick={() => color(hex)} />)}
          </>}
          <button className={button + " ml-auto"} disabled={!modes[draft.mode]}
            onClick={() => update(draft, true)}>{t("Save to device")}</button>
        </div>
      </fieldset>}
      {status && <p role="status" className="text-xs text-amber-300">{t(status)}</p>}
    </section>
  );
}

function Tuning() {
  const { t } = useI18n();
  const [live, setLive] = useState<AmdSetting[]>([]);
  const [draft, setDraft] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    let active = true;
    invoke<AmdSetting[]>("get_amd_gpu_settings").then(data => {
      if (active) setLive(data);
    }).catch(e => { if (active) setStatus(String(e)); });
    return () => { active = false; };
  }, []);

  const value = (s: AmdSetting) => draft[s.id] ?? s.value;
  const changes = live.filter(s => value(s) !== s.value).map(s => ({ id: s.id, value: value(s) }));
  const zero = live.find(s => s.id === 15);
  const curve = live.filter(s => s.id >= 19);
  function edit(id: number, n: number) {
    setStatus("");
    setDraft(prev => ({ ...prev, [id]: n }));
  }

  async function apply(reset: boolean) {
    setBusy(true);
    setStatus("");
    try {
      const data = await invoke<AmdSetting[]>(reset ? "reset_amd_gpu_settings" : "set_amd_gpu_settings",
        reset ? {} : { changes });
      setLive(data);
      setDraft({});
      setStatus("Applied");
    } catch (e) {
      setStatus(String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!live.length && !status) return null;
  return (
    <section className="cyber-card p-4 space-y-4">
      <h3 className={title}>{t("GPU Performance & Fan Settings")}</h3>
      {!!live.length && <fieldset disabled={busy} className="space-y-4">
        {live.filter(s => s.id < 15).map(s => (
          <label key={s.id} className="block text-xs">
            <span className="flex justify-between">
              {t(s.id === 9 ? "Power Limit" : s.id === 0 ? "Max Core Clock" : "Max Memory Clock")}
              <b className="font-mono text-[#00E5FF]">{value(s)} {s.id === 9 ? "%" : "MHz"}</b>
            </span>
            <input className="w-full accent-[#FF1744]" type="range" min={s.min} max={s.max}
              value={value(s)} onChange={e => edit(s.id, e.target.valueAsNumber)} />
            <span className="flex justify-between text-slate-500"><span>{s.min}</span>{s.max}</span>
          </label>
        ))}
        {zero && <label className="flex gap-2 items-center text-xs">
          <input type="checkbox" role="switch" className="accent-[#FF1744]" checked={value(zero) !== 0}
            onChange={e => edit(zero.id, Number(e.target.checked))} />{t("Zero RPM")}
        </label>}
        {!!curve.length && <div className="space-y-2">
          <h4 className="text-xs font-bold">{t("Fan curve")}</h4>
          <div className="grid grid-cols-5 grid-rows-2 grid-flow-col gap-2">
            {curve.map(s => (
              <label key={s.id} className="text-xs text-slate-400">
                P{Math.floor((s.id - 19) / 2) + 1} · {s.id % 2 ? "°C" : "%"}
                <input type="number" min={s.min} max={s.max} value={Number.isNaN(value(s)) ? "" : value(s)}
                  className="mt-1 w-full rounded-sm border border-white/15 bg-black/30 p-2 font-mono text-white invalid:border-red-500"
                  onChange={e => edit(s.id, e.target.valueAsNumber)} />
              </label>
            ))}
          </div>
        </div>}
        <div className="flex gap-2">
          <button className={button + " bg-[#FF1744]/80 text-white"}
            disabled={!changes.length || live.some(s => !Number.isInteger(value(s)) || value(s) < s.min || value(s) > s.max)}
            onClick={() => apply(false)}>{t("Apply")}</button>
          <button className={button} onClick={() => apply(true)}>{t("Reset to Default")}</button>
        </div>
      </fieldset>}
      {status && <p role="status" className="text-xs text-amber-300">{t(status)}</p>}
    </section>
  );
}

export function GpuTab({ rgb }: { rgb: boolean }) {
  const { t } = useI18n();
  const [sample, setSample] = useState<AmdSample>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    let pending = false;
    async function poll() {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const data = await invoke<AmdSample>("get_amd_gpu_telemetry");
        if (active) { setSample(data); setError(""); }
      } catch (e) {
        if (active) { setSample(undefined); setError(String(e)); }
      } finally {
        pending = false;
      }
    }
    void poll();
    const timer = window.setInterval(poll, 2000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const g = sample;
  return (
    <div className="space-y-4 text-slate-200">
      <section className="cyber-card p-4 space-y-3">
        <h2 className="text-lg font-black text-white">{g?.name ?? t("AMD GPU")}</h2>
        {error && <p className="text-xs text-amber-300">{t(error)}</p>}
        {g && <div className="grid grid-cols-3 gap-3 lg:grid-cols-5">
          {[
            ["Edge", unit(g.edge, "°C")], ["Hotspot", unit(g.hotspot, "°C")],
            ["Memory temperature", unit(g.memory_temp, "°C")],
            ["Fan", unit(g.rpm, " RPM") + " / " + unit(g.fan, "%")],
            ["Chip power", unit(g.power, " W")], ["GPU usage", unit(g.activity, "%")],
            ["Core clock", unit(g.core, " MHz")], ["Memory clock", unit(g.memory, " MHz")],
            ["Voltage", unit(g.voltage, " mV")], ["VRAM", (g.used ?? "—") + " / " + unit(g.total, " MiB")],
          ].map(([label, reading]) => (
            <div key={label}>
              <div className="text-[11px] text-slate-400">{t(label)}</div>
              <div className="font-mono text-xs text-[#00E5FF]">{reading}</div>
            </div>
          ))}
        </div>}
      </section>
      {rgb && <Lighting />}
      <Tuning />
    </div>
  );
}
