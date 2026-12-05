import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { instrumentBank, portableIds, encodeJuce, decodeJuce, portableState, setPortablePreset } from "../src/audio/portable-bank.ts";
import { PortableVoice } from "../src/audio/instrument-worklet.js";

test("JUCE state encoding roundtrips byte boundaries and rejects unbounded input", () => {
  for (let length = 0; length < 130; length++) {
    const data = Uint8Array.from({ length }, (_, i) => (i * 119 + length) & 255);
    assert.deepEqual(decodeJuce(encodeJuce(data)), data);
  }
  for (const value of ["bad", "999999999.A", "4.A", "1.@@"]) assert.throws(() => decodeJuce(value));
});
test("Android reads actual Windows states including manual values and writes restorable nested states", () => {
  const project = JSON.parse(readFileSync("examples/Cinco instrumentos.studiowav", "utf8"));
  for (const track of project.tracks) for (const slot of track.plugins ?? []) {
    const old = portableState(slot)!;
    assert.ok(old);
    assert.equal(slot.name, instrumentBank[old.id].name);
    assert.ok(old.values.level > 0);
    const copy = structuredClone(slot);
    setPortablePreset(copy, 7, { level: .3 });
    const restored = portableState(copy)!;
    assert.equal(restored.id, old.id); assert.equal(restored.preset, 7); assert.equal(restored.values.level, .3);
  }
});
test("all forty mobile programs render finite, audible, distinct audio and terminate", () => {
  for (const id of portableIds) {
    const hashes = new Set<string>();
    for (const preset of instrumentBank[id].presets) {
      const voice = new PortableVoice(id, preset.values, 60, .8, .3, 24000);
      const audio = Float32Array.from({ length: 24000 }, () => voice.next());
      assert.ok(audio.every(Number.isFinite), `${id}: ${preset.name} invalid samples`);
      const rms = Math.sqrt(audio.reduce((s, v) => s + v * v, 0) / audio.length);
      assert.ok(rms > .0001, `${id}: ${preset.name} is silent (${rms})`);
      assert.ok(audio.every((v) => Math.abs(v) <= .951));
      hashes.add(createHash("sha256").update(new Uint8Array(audio.buffer)).digest("hex"));
      for (let i = 0; i < 24000 * 14 && !voice.done; i++) voice.next();
      assert.ok(voice.done, `${id}: ${preset.name} never ended`);
    }
    assert.equal(hashes.size, 8, `${id}: duplicate audio`);
  }
});
