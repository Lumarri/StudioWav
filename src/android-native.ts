import { android } from "./platform.ts";
import type { NativeStatus } from "./audio/desktop-engine.ts";

const bridge = window.StudioWavAndroid;
if (android && bridge?.nativeRequest) {
  const pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void; timer: number }>();
  const listeners = new Set<(status: NativeStatus) => void>();
  let sequence = 0;
  window.addEventListener("studiowav:native-response", (event) => {
    const detail = (event as CustomEvent<{ id: string; result: unknown; error?: string }>).detail;
    const request = pending.get(detail?.id);
    if (!request) return;
    pending.delete(detail.id);
    clearTimeout(request.timer);
    if (detail.error) request.reject(new Error(detail.error));
    else request.resolve(detail.result);
  });
  window.addEventListener("studiowav:native-status", (event) => {
    const status = (event as CustomEvent<NativeStatus>).detail;
    listeners.forEach((listener) => listener(status));
  });
  window.studioNative = {
    request(command, args = {}) {
      if (["init", "play", "preview", "recordStart"].includes(command) && !bridge.requestAudioFocus())
        return Promise.reject(new Error("Android no pudo conceder el audio."));
      const id = String(++sequence);
      return new Promise((resolve, reject) => {
        const timer = window.setTimeout(() => {
          pending.delete(id);
          reject(new Error("El motor de audio no respondió a tiempo."));
        }, ["render", "project"].includes(command) ? 300000 : 30000);
        pending.set(id, { resolve, reject, timer });
        try { bridge.nativeRequest!(id, command, JSON.stringify(args)); }
        catch (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    },
    async pickPluginFolder() { return null; },
    async openRecordings() { bridge.openRecordings?.(); },
    onStatus(callback) { listeners.add(callback); return () => listeners.delete(callback); },
  };
}
