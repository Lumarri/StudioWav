import { useState } from "react";
import { instrumentBank, portableIds, portableState, setPortablePreset, portableDescription, portableRange } from "./audio/portable-bank.ts";
import type { PortableId } from "./audio/portable-bank.ts";
import type { Project, Track } from "./model.ts";
import type { FoundPlugin } from "./audio/desktop-engine.ts";

export function PortableInstruments({ onAdd }: { onAdd: (plugin: FoundPlugin, preset: number) => Promise<void> }) {
  const [programs, setPrograms] = useState<Partial<Record<PortableId, number>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <section aria-label="Instrumentos incluidos" className="portable-library">
    <h3>Cinco instrumentos · 40 presets</h3>
    <div className="instrument-options vst-instrument-options">
      {portableIds.map((key) => <div className="library-instrument" key={key}>
        <button disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          try { await onAdd({ name: instrumentBank[key].name, bundledId: key, instrument: true, manufacturer: "StudioWav", path: "", description: portableDescription(key) }, programs[key] ?? 0); }
          catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          finally { setBusy(false); }
        }}><div><strong>{instrumentBank[key].name}</strong><small>{instrumentBank[key].category}</small></div><span>+ Añadir</span></button>
        <label className="library-preset">Preset<select aria-label={`Preset de ${instrumentBank[key].name}`} value={programs[key] ?? 0} disabled={busy} onChange={(e) => setPrograms({ ...programs, [key]: +e.target.value })}>
          {instrumentBank[key].presets.map((p, i) => <option value={i} key={p.name}>{p.name}</option>)}
        </select></label>
      </div>)}
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}

export function PortableControls({ project, track, onChange }: { project: Project; track: Track; onChange: (p: Project) => void }) {
  const slot = track.plugins?.find((s) => s.description.startsWith("studiowav-bundled:") || /manufacturer="StudioWav"/.test(s.description));
  if (!slot) return null;
  let state;
  try { state = portableState(slot); }
  catch { return <p role="alert">No se pudo leer el estado de este instrumento. Desactívalo o vuelve a añadirlo.</p>; }
  if (!state) return null;
  return <section className="channel-effect-card" aria-label="Instrumento del canal">
    <h3>{instrumentBank[state.id].name}</h3>
    <label className="library-preset">Preset<select aria-label="Preset del instrumento" value={state.preset} onChange={(e) => {
      const next = structuredClone(project);
      setPortablePreset(next.tracks.find((t) => t.id === track.id)!.plugins!.find((s) => s.id === slot.id)!, +e.target.value);
      onChange(next);
    }}>{instrumentBank[state.id].presets.map((p, i) => <option value={i} key={p.name}>{p.name}</option>)}</select></label>
    <div className="channel-effect-controls">{Object.entries(state.values).map(([key, value]) => {
      const range = portableRange(state.id, key);
      if (!range) return null;
      const label = ({ level: "Volumen del instrumento", attack: "Ataque (ms)", decay: state.id === "piano" ? "Caída (s)" : "Caída (ms)", sustain: "Sostenido", release: "Liberación (ms)", cutoff: "Filtro (Hz)", tone: "Brillo", hammer: "Martillo", width: "Anchura estéreo", tune: "Afinación (Hz)", sweep: "Barrido de tono", pitchDecay: "Caída del tono (ms)", click: "Click", drive: "Saturación", wave1: "Onda 1", wave2: "Onda 2", wave3: "Onda 3", detune: "Desafinación (cents)", mix: "Mezcla 2+3", tune3: "Osc. 3 (semitonos)", ratio1: "Ratio FM 1", ratio2: "Ratio FM 2", index1: "Índice FM 1", index2: "Índice FM 2", feedback: "Realimentación FM", modDecay: "Caída FM (ms)", brightness: "Brillo de cuerda", damping: "Resonancia", pick: "Pulsación", body: "Cuerpo" } as Record<string, string>)[key] ?? key;
      const step = /^wave\d$/.test(key) || key === "tune3" ? 1 : /^ratio\d$/.test(key) ? .5 : range[1] > 100 ? 1 : .001;
      return <label key={key}>{label}<output>{value.toFixed(range[1] > 100 ? 0 : 2)}</output><input aria-label={label} type="range" min={range[0]} max={range[1]} step={step} value={value} onChange={(e) => {
        const next = structuredClone(project);
        setPortablePreset(next.tracks.find((t) => t.id === track.id)!.plugins!.find((s) => s.id === slot.id)!, state!.preset, { ...state!.values, [key]: +e.target.value });
        onChange(next);
      }} /></label>;
    })}</div>
  </section>;
}
