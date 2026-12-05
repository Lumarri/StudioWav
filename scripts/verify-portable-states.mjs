import { createRequire } from "node:module";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import assert from "node:assert/strict";
import { createProject } from "../src/model.ts";
import { addPluginTrack } from "../src/plugins.ts";
import { nativeProject } from "../src/audio/native-project.ts";
import { portableIds, instrumentBank, portableDescription, setPortablePreset } from "../src/audio/portable-bank.ts";
const { NativeAudio } = createRequire(import.meta.url)("../electron/native.cjs");
const profile = await mkdtemp(path.join(os.tmpdir(), "studiowav-mobile-state-"));
const audio = new NativeAudio({ isPackaged: false, getPath: () => profile }, () => {});
try {
  const report = [];
  for (const key of portableIds) {
    const project = createProject(false);
    const plugin = { name: instrumentBank[key].name, description: portableDescription(key), manufacturer: "StudioWav", bundledId: key, path: "", instrument: true };
    const track = addPluginTrack(project, plugin);
    project.tracks = [track];
    setPortablePreset(track.plugins[0], 7, { level: .3 });
    project.patterns[0].channels[track.id].notes = [{ id: "note", pitch: 60, start: 0, length: 2, velocity: .8 }];
    await audio.request("project", { ...nativeProject(project, "pattern", project.patterns[0].id), restoreStates: true });
    const parameters = await audio.request("parameters", { trackId: track.id, pluginId: track.plugins[0].id });
    assert.equal(parameters.find((p) => p.name === "Program").text, instrumentBank[key].presets[7].name);
    assert.ok(Math.abs(parameters.find((p) => p.name === "Level").value - .3) < .0001);
    const rendered = await audio.request("render", { sampleRate: 44100, bitDepth: 16 });
    assert.ok(rendered.audio.length > 100000);
    report.push({ instrument: key, preset: instrumentBank[key].presets[7].name, level: .3, nativeRestored: true });
  }
  await mkdir("test-results", { recursive: true });
  await writeFile("test-results/portable-windows-states.json", JSON.stringify(report, null, 2));
  console.log("All five Android-generated states restored in the real Windows VST3 host.");
} finally {
  audio.close();
  if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith("studiowav-mobile-state-"))
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
