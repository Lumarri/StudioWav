type AndroidBridge = {
  platform(): string;
  readAutosave(): string | null;
  writeAutosave(json: string): boolean;
  requestAudioFocus(): boolean;
  beginExport(name: string, type: string): string;
  appendExport(token: string, base64: string): boolean;
  finishExport(token: string): boolean;
  cancelExport(token: string): void;
  nativeRequest?(id: string, command: string, args: string): void;
  exportNativeFile?(token: string, name: string, type: string): string;
  openRecordings?(): void;
};
declare global {
  interface Window {
    StudioWavAndroid?: AndroidBridge;
    studioWavBack?: () => boolean;
  }
}
export const android = typeof window !== "undefined" && window.StudioWavAndroid?.platform() === "android";
export const compactScreen = () => android || window.matchMedia("(max-width: 1000px), (pointer: coarse)").matches;
export function readAutosave(key: string) {
  return android ? window.StudioWavAndroid!.readAutosave() : localStorage.getItem(key);
}
export function writeAutosave(key: string, json: string) {
  if (android) {
    if (!window.StudioWavAndroid!.writeAutosave(json)) throw new Error("No se pudo guardar el proyecto en Android.");
  } else localStorage.setItem(key, json);
}

export class AndroidNativeFileBlob extends Blob {
  readonly fileToken: string;
  readonly fileBytes: number;
  constructor(fileToken: string, fileBytes: number) {
    super([], { type: "audio/wav" });
    this.fileToken = fileToken;
    this.fileBytes = fileBytes;
  }
  override get size() { return this.fileBytes; }
}

/** Confirm saves only after the document provider writes; chunks bound bridge memory. */
export async function saveBlob(blob: Blob, name: string) {
  if (!android) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = name;
    document.body.append(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return;
  }
  if (blob.size > 250_000_000) throw new Error("El archivo supera 250 MB.");
  const bridge = window.StudioWavAndroid!;
  if (blob instanceof AndroidNativeFileBlob) {
    if (!bridge.exportNativeFile) throw new Error("No se puede exportar el audio nativo.");
    let token = "";
    let listener: ((event: Event) => void) | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        listener = (event: Event) => {
          const detail = (event as CustomEvent<{ token: string; error: string }>).detail;
          if (detail?.token !== token) return;
          detail.error ? reject(new Error(detail.error)) : resolve();
        };
        window.addEventListener("studiowav:android-export", listener);
        token = bridge.exportNativeFile!(blob.fileToken, name, blob.type);
        if (!token) reject(new Error("No se pudo abrir el selector de archivos."));
      });
    } finally {
      if (listener) window.removeEventListener("studiowav:android-export", listener);
      if (token) bridge.cancelExport(token);
    }
    return;
  }
  const token = bridge.beginExport(name, blob.type || "application/octet-stream");
  if (!token) throw new Error("Termina el guardado actual antes de exportar otro archivo.");
  let listener: ((event: Event) => void) | undefined;
  try {
    for (let offset = 0; offset < blob.size; offset += 49152) {
      const bytes = new Uint8Array(await blob.slice(offset, offset + 49152).arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      if (!bridge.appendExport(token, btoa(binary))) throw new Error("No se pudo preparar el archivo.");
    }
    await new Promise<void>((resolve, reject) => {
      listener = (event: Event) => {
        const detail = (event as CustomEvent<{ token: string; error: string }>).detail;
        if (detail?.token !== token) return;
        detail.error ? reject(new Error(detail.error)) : resolve();
      };
      window.addEventListener("studiowav:android-export", listener);
      if (!bridge.finishExport(token)) reject(new Error("No se pudo abrir el selector de archivos."));
    });
  } finally {
    if (listener) window.removeEventListener("studiowav:android-export", listener);
    bridge.cancelExport(token);
  }
}
