import bank from "../../electron/instruments.json" with { type: "json" };
import descriptors from "../../electron/instrument-descriptors.json" with { type: "json" };
import type { PluginSlot, Track } from "../model.ts";

export const instrumentBank = bank;
export type PortableId = keyof typeof bank;
export const portableIds = Object.keys(bank) as PortableId[];
export const portableDescription = (id: PortableId) => descriptors[id];
const ranges: Record<string, [number, number]> = {
  level: [0, 1], attack: [1, 3000], sustain: [0, 1], cutoff: [80, 18000],
  wave1: [0, 3], wave2: [0, 3], wave3: [0, 3], detune: [0, 35], mix: [0, 1], tune3: [-24, 24],
  ratio1: [.5, 12], ratio2: [.5, 12], index1: [0, 12], index2: [0, 8], feedback: [0, .9], modDecay: [20, 8000],
  brightness: [.05, .99], damping: [.1, .999], pick: [0, 1], body: [0, 1],
  tune: [30, 100], sweep: [0, 300], pitchDecay: [5, 180], click: [0, 1], drive: [0, 1],
  tone: [0, 1], hammer: [0, 1], width: [0, 1],
};
export function portableRange(id: PortableId, key: string): [number, number] | undefined {
  if (key === "decay") return id === "piano" ? [.3, 12] : id === "kick" ? [60, 2400] : [20, 12000];
  if (key === "release") return id === "piano" ? [20, 1800] : [10, 5000];
  return ranges[key];
}
const alphabet = ".ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+";

// JUCE MemoryBlock uses little-endian six-bit groups and a decimal byte count.
export function decodeJuce(text: string): Uint8Array {
  const match = /^(\d+)\.([.A-Za-z0-9+]*)$/.exec(text);
  if (!match || +match[1] > 1_000_000 || match[2].length !== Math.ceil(+match[1] * 8 / 6))
    throw new Error("Estado de instrumento inválido.");
  const bytes = new Uint8Array(+match[1]);
  for (let i = 0; i < match[2].length; i++) {
    const value = alphabet.indexOf(match[2][i]), bit = i * 6;
    bytes[bit >> 3] |= (value << (bit & 7)) & 255;
    if ((bit & 7) > 2 && (bit >> 3) + 1 < bytes.length) bytes[(bit >> 3) + 1] |= value >> (8 - (bit & 7));
  }
  return bytes;
}
export function encodeJuce(bytes: Uint8Array) {
  let text = `${bytes.length}.`;
  for (let bit = 0; bit < bytes.length * 8; bit += 6) {
    const value = ((bytes[bit >> 3] >> (bit & 7)) | ((bytes[(bit >> 3) + 1] ?? 0) << (8 - (bit & 7)))) & 63;
    text += alphabet[value];
  }
  return text;
}
function xmlBinary(xml: string) {
  const data = new TextEncoder().encode(xml);
  const result = new Uint8Array(data.length + 9);
  new DataView(result.buffer).setUint32(0, 0x21324356, true);
  new DataView(result.buffer).setUint32(4, data.length, true);
  result.set(data, 8);
  return result;
}
function readXml(bytes: Uint8Array) {
  if (bytes.length < 9) throw new Error("Estado de instrumento incompleto.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(4, true);
  if (view.getUint32(0, true) !== 0x21324356 || length > bytes.length - 8)
    throw new Error("Estado de instrumento no compatible.");
  return new TextDecoder().decode(bytes.subarray(8, 8 + length));
}
export function portableId(slot: PluginSlot): PortableId | undefined {
  const stable = /^studiowav-bundled:(piano|kick|triple|fm|pluck)$/.exec(slot.description)?.[1] as PortableId | undefined;
  if (stable) return stable;
  if (/manufacturer="StudioWav"/.test(slot.description))
    return portableIds.find((key) => bank[key].name === slot.name);
}
export function portableState(slot: PluginSlot) {
  const id = portableId(slot);
  if (!id) return undefined;
  let preset = 0;
  let parameters: Record<string, number> = {};
  if (slot.state) {
    const wrapper = readXml(decodeJuce(slot.state));
    const component = /<IComponent>([\s\S]*?)<\/IComponent>/.exec(wrapper)?.[1];
    const xml = component ? readXml(decodeJuce(component)) : wrapper;
    const tag = id === "piano" || id === "kick" ? "StudioWavInstrument" : "StudioWavSynth";
    if (!xml.includes(`<${tag} `) || (tag === "StudioWavSynth" && !xml.includes(`instrument="${id}"`)))
      throw new Error("El estado pertenece a otro instrumento.");
    preset = Math.max(0, Math.min(7, Number(/program="(\d+)"/.exec(xml)?.[1] ?? 0)));
    for (const p of xml.matchAll(/<PARAM\s+id="([A-Za-z0-9]+)"\s+value="([+\-\d.eE]+)"\s*\/>/g))
      if (Number.isFinite(+p[2])) parameters[p[1]] = +p[2];
  }
  const values: Record<string, number> = { ...bank[id].presets[preset].values, ...parameters };
  // Reject malformed values before passing data to the realtime thread.
  if (Object.values(values).some((v) => !Number.isFinite(v) || Math.abs(v) > 1_000_000))
    throw new Error("Parámetros de instrumento inválidos.");
  for (const key of Object.keys(values)) {
    const range = portableRange(id, key);
    if (!range || !(key in bank[id].presets[preset].values)) { delete values[key]; continue; }
    values[key] = Math.max(range[0], Math.min(range[1], values[key]));
  }
  return { id, preset, values };
}
export function setPortablePreset(slot: PluginSlot, preset: number, custom: Record<string, number> = {}) {
  const id = portableId(slot);
  if (!id) throw new Error("Este plugin requiere StudioWav para Windows.");
  preset = Math.max(0, Math.min(7, Math.round(preset)));
  const values = { ...bank[id].presets[preset].values, ...custom };
  const tag = id === "piano" || id === "kick" ? "StudioWavInstrument" : "StudioWavSynth";
  const xml = `<${tag} program="${preset}"${tag === "StudioWavSynth" ? ` instrument="${id}"` : ""}>`
    + Object.entries(values).map(([key, value]) => `<PARAM id="${key}" value="${value}"/>`).join("") + `</${tag}>`;
  slot.state = encodeJuce(xmlBinary(`<VST3PluginState><IComponent>${encodeJuce(xmlBinary(xml))}</IComponent></VST3PluginState>`));
}
export function trackPortableState(track: Track) {
  const slot = track.plugins?.find((p) => portableId(p));
  return slot ? { ...portableState(slot)!, bypassed: slot.bypassed } : undefined;
}
