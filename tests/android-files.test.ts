import { test } from "node:test";
import assert from "node:assert/strict";

test("Android exports stream exact bytes, wait for document write, propagate cancellation and release tokens", async () => {
  const events = new EventTarget();
  let chunks: Uint8Array[] = [], cancelled = 0, finish = 0;
  const bridge = {
    platform: () => "android",
    beginExport: () => "export-token",
    appendExport: (_token: string, data: string) => { chunks.push(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))); return true; },
    finishExport: () => { finish++; return true; },
    cancelExport: () => { cancelled++; },
  };
  Object.assign(globalThis, { window: {
    StudioWavAndroid: bridge,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  } });
  const { saveBlob, AndroidNativeFileBlob } = await import("../src/platform.ts");
  const data = Uint8Array.from({ length: 160000 }, (_, i) => (i * 37) & 255);
  let settled = false;
  const saving = saveBlob(new Blob([data]), "Test.wav").then(() => { settled = true; });
  for (let i = 0; i < 100 && !finish; i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(finish, 1); assert.equal(settled, false);
  assert.equal(chunks.length, 4);
  assert.deepEqual(Buffer.concat(chunks), Buffer.from(data));
  events.dispatchEvent(new CustomEvent("studiowav:android-export", { detail: { token: "unrelated", error: "" } }));
  await Promise.resolve(); assert.equal(settled, false);
  events.dispatchEvent(new CustomEvent("studiowav:android-export", { detail: { token: "export-token", error: "" } }));
  await saving; assert.equal(cancelled, 1);

  finish = 0; chunks = [];
  const rejected = saveBlob(new Blob([data]), "Cancel.wav");
  const assertion = assert.rejects(rejected, /cancelado/);
  for (let i = 0; i < 100 && !finish; i++) await new Promise((r) => setTimeout(r, 5));
  events.dispatchEvent(new CustomEvent("studiowav:android-export", { detail: { token: "export-token", error: "Guardado cancelado." } }));
  await assertion; assert.equal(cancelled, 2);

  bridge.appendExport = () => false;
  await assert.rejects(saveBlob(new Blob([data]), "Failure.wav"), /preparar/);
  assert.equal(cancelled, 3);

  let requested = "";
  Object.assign(bridge, { exportNativeFile: (token: string) => { requested = token; return "native-export"; } });
  const nativeSave = saveBlob(new AndroidNativeFileBlob("render-file", 123456), "Render.wav");
  assert.equal(requested, "render-file");
  events.dispatchEvent(new CustomEvent("studiowav:android-export", { detail: { token: "native-export", error: "" } }));
  await nativeSave;
  assert.equal(cancelled, 4);
});
