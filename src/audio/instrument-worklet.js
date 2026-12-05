// Original StudioWav DSP, ported from native/Instruments.cpp and native/Synths.cpp.
// Pure voice class is also exercised without a browser by the audio tests.
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
function oscillator(phase, delta, shape) {
  if (shape === 1) return 2 * phase - 1 - blep(phase, delta);
  if (shape === 2) return (phase < .5 ? 1 : -1) + blep(phase, delta) - blep((phase + .5) % 1, delta);
  if (shape === 3) return 1 - 4 * Math.abs(phase - .5);
  return Math.sin(TAU * phase);
}
export class PortableVoice {
  constructor(id, values, pitch, velocity, duration, rate) {
    this.id = id; this.p = values; this.rate = rate;
    this.hz = clamp(440 * 2 ** ((pitch - 69) / 12), 6, rate * .4);
    this.pitch = pitch; this.velocity = clamp(velocity, 0, 1);
    this.duration = Math.max(.001, duration); this.age = 0;
    this.phase = new Float64Array(12); this.feedback = 0;
    this.filter1 = 0; this.filter2 = 0; this.previous = 0; this.write = 0;
    this.random = (pitch * 1907 + 674) >>> 0;
    this.releaseLevel = 1;
    this.alpha = 1 - Math.exp(-TAU * Math.min(values.cutoff ?? 18000, rate * .4) / rate);
    this.release = Math.max(.001, (values.release ?? 180) / 1000);
    this.pan = id === "piano" ? clamp((pitch - 60) / 36, -1, 1) * values.width * .7 : 0;
    this.left = Math.sqrt((1 - this.pan) * .5); this.right = Math.sqrt((1 + this.pan) * .5);
    if (id === "pluck") {
      this.string = new Float32Array(Math.ceil(rate / 6) + 8);
      let smooth = 0;
      for (let i = 0; i < this.string.length; i++) {
        const noise = this.noise(); smooth += values.brightness * (noise - smooth);
        this.string[i] = smooth * (1 - values.pick * .6) + noise * values.pick * .25;
      }
      this.delay = clamp(rate / this.hz - (1 - values.brightness), 2, this.string.length - 2);
      this.loss = Math.pow(.001, 1 / (this.hz * values.decay / 1000)) * (.985 + values.damping * .01499);
    }
    this.tuning = [1, 2 ** ((values.detune ?? 0) / 1200), 2 ** ((values.tune3 ?? 0) / 12 - (values.detune ?? 0) / 1200)];
    this.done = false;
  }
  noise() { this.random = (Math.imul(1664525, this.random) + 1013904223) >>> 0; return this.random / 2147483648 - 1; }
  envelope(time) {
    const p = this.p, attack = Math.max(.0001, p.attack / 1000), decay = Math.max(.001, p.decay / 1000);
    return time < attack ? time / attack : time < attack + decay ? 1 + (p.sustain - 1) * (time - attack) / decay : p.sustain;
  }
  next() {
    if (this.done) return 0;
    const p = this.p, t = this.age, sr = this.rate, hz = this.hz;
    let x = 0;
    if (this.id === "kick") {
      const f = (p.tune + p.sweep * Math.exp(-t / (p.pitchDecay / 1000))) * 2 ** ((this.pitch - 60) / 12);
      this.phase[0] = (this.phase[0] + Math.min(f, sr * .4) / sr) % 1;
      const env = Math.exp(-t * 6.907755 / (p.decay / 1000));
      x = Math.sin(TAU * this.phase[0]) * env + this.noise() * p.click * Math.exp(-t * 600);
      x = Math.tanh(x * (1 + p.drive * 6)) / Math.tanh(1 + p.drive * 6);
      x *= Math.min(1, t * 1800) * this.velocity * .8;
      if (env < .00003) this.done = true;
    } else if (this.id === "piano") {
      const bright = .22 + p.tone * .65 + this.velocity * .28;
      for (let h = 0; h < 12; h++) {
        const harmonic = h + 1, partialHz = hz * harmonic * Math.sqrt(1 + .00008 * harmonic * harmonic);
        if (partialHz >= sr * .45) continue;
        this.phase[h] = (this.phase[h] + partialHz / sr) % 1;
        const decay = p.decay / (1 + h * .22) * (440 / hz) ** .16;
        x += Math.sin(TAU * this.phase[h]) * bright ** h / harmonic * Math.exp(-t * 3.5 / decay);
      }
      x += this.noise() * p.hammer * (.3 + this.velocity * .7) * Math.exp(-t * 650) * .35;
      if (t >= this.duration) this.releaseLevel *= Math.exp(-1 / (sr * this.release));
      x *= (1 - Math.exp(-t * 1900)) * this.releaseLevel * this.velocity ** 2 * .27;
      if (this.releaseLevel < .00003 || t > p.decay * 4) this.done = true;
    } else {
      let env = this.envelope(t);
      if (t >= this.duration) {
        env = this.envelope(this.duration) * Math.max(0, 1 - (t - this.duration) / this.release);
        if (t >= this.duration + this.release) this.done = true;
      }
      if (this.id === "triple") {
        for (let o = 0; o < 3; o++) {
          const delta = Math.min(.4, hz * this.tuning[o] / sr);
          x += oscillator(this.phase[o], delta, Math.round(p[`wave${o + 1}`])) * (o ? p.mix : 1);
          this.phase[o] = (this.phase[o] + delta) % 1;
        }
        x /= 1 + 2 * p.mix;
      } else if (this.id === "fm") {
        const mod = Math.exp(-t / (p.modDecay / 1000));
        for (let sub = 0; sub < 2; sub++) {
          const m2 = Math.sin(TAU * this.phase[2] + p.feedback * this.feedback); this.feedback = m2;
          const m1 = Math.sin(TAU * this.phase[1] + (hz * p.ratio2 < sr * .4 ? p.index2 : 0) * mod * m2);
          x += .5 * Math.sin(TAU * this.phase[0] + (hz * p.ratio1 < sr * .4 ? p.index1 : 0) * mod * m1);
          this.phase[0] = (this.phase[0] + hz / (sr * 2)) % 1;
          this.phase[1] = (this.phase[1] + hz * p.ratio1 / (sr * 2)) % 1;
          this.phase[2] = (this.phase[2] + hz * p.ratio2 / (sr * 2)) % 1;
        }
      } else {
        const buffer = this.string;
        let read = this.write - this.delay; if (read < 0) read += buffer.length;
        const a = Math.floor(read), fraction = read - a;
        x = buffer[a] * (1 - fraction) + buffer[(a + 1) % buffer.length] * fraction;
        buffer[this.write] = (p.brightness * x + (1 - p.brightness) * this.previous) * this.loss;
        this.previous = x; this.write = (this.write + 1) % buffer.length;
        x = x * .8 + p.body * Math.sin(TAU * this.phase[0]) * Math.exp(-t * 3);
        this.phase[0] = (this.phase[0] + hz / sr) % 1;
      }
      this.filter1 += this.alpha * (x - this.filter1); this.filter2 += this.alpha * (this.filter1 - this.filter2);
      x = this.filter2 * env * this.velocity * (this.id === "pluck" ? .64 : .32);
    }
    this.age += 1 / sr;
    return .95 * Math.tanh(x * p.level);
  }
}

if (typeof registerProcessor !== "undefined") {
  class StudioWavInstrument extends AudioWorkletProcessor {
    constructor(options) {
      super();
      const p = options.processorOptions;
      this.voice = new PortableVoice(p.id, p.values, p.pitch, p.velocity, p.duration, sampleRate);
      this.start = Math.round(p.start * sampleRate);
      this.stopped = false;
      this.port.onmessage = () => { this.stopped = true; };
    }
    process(_inputs, outputs) {
      const channels = outputs[0];
      for (let i = 0; i < channels[0].length; i++) {
        if (currentFrame + i < this.start || this.stopped) continue;
        const x = this.voice.next();
        channels[0][i] = x * this.voice.left;
        if (channels[1]) channels[1][i] = x * this.voice.right;
      }
      if (this.stopped || this.voice.done) { this.port.postMessage("ended"); return false; }
      return true;
    }
  }
  registerProcessor("studiowav-instrument", StudioWavInstrument);
}
