import type { SoundEffectId } from "../engine/types.ts";

// Warm architectural ambient chord voicings (MIDI notes: Cmaj9 -> Am9 -> Fmaj7 -> G6)
const AMBIENT_CHORDS: readonly (readonly number[])[] = [
  [48, 55, 62, 64],
  [45, 52, 59, 60],
  [41, 48, 55, 57],
  [43, 50, 55, 59],
];

// Subtle crystalline harmonic plucks over the ambient pad
const AMBIENT_MOTIF = [72, 0, 76, 0, 74, 0, 0, 67, 71, 0, 74, 0, 72, 0, 0, 0];

// Tense low pulse bass pattern during high alert / fire
const ALERT_PULSE_NOTES = [36, 36, 39, 36, 36, 41, 39, 34];

const SFX_SONGS: Partial<Record<SoundEffectId, number[]>> = {
  pour: [310, 392, 348],
  stir: [523, 622],
  stir2: [659, 784],
  tap: [240],
  pop: [520, 720],
  put: [440, 349],
  bad: [220, 165],
  dash: [280, 420],
  tick: [840],
  fire: [185, 246, 164],
  switch: [587, 880],
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private muted: boolean;
  private paused = false;
  private nextBeat = 0;
  private beat = 0;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  private syncMasterGain(): void {
    if (!this.ctx || this.ctx.state === "closed" || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const target = this.muted || this.paused ? 0 : 1;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.015);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncMasterGain();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.syncMasterGain();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.unlock();
      this.play("pop");
    }
    return this.muted;
  }

  resetMusic(): void {
    this.beat = 0;
    this.nextBeat = 0;
  }

  unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.syncMasterGain();
  }

  private ensureContext(): AudioContext | null {
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      if (this.ctx && this.ctx.state === "closed") {
        this.ctx = null;
        this.masterGain = null;
        this.compressor = null;
      }
      if (!this.ctx || !this.masterGain || !this.compressor) {
        const ctx = this.ctx ?? new AudioCtor();
        const masterGain = ctx.createGain();
        masterGain.gain.value = this.muted || this.paused ? 0 : 1;
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 12;
        compressor.ratio.value = 6;
        compressor.attack.value = 0.005;
        compressor.release.value = 0.12;
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);
        this.ctx = ctx;
        this.masterGain = masterGain;
        this.compressor = compressor;
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private context(): AudioContext | null {
    if (this.muted || this.paused) return null;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== "running" || !this.masterGain) return null;
    return ctx;
  }

  private getOutput(audio: AudioContext): AudioNode {
    return this.masterGain ?? audio.destination;
  }

  play(sfx: SoundEffectId): void {
    const audio = this.context();
    if (!audio) return;

    if (sfx === "alarm") {
      this.playAlarm(audio);
      return;
    }
    if (sfx === "explosion") {
      this.playExplosion(audio);
      return;
    }
    if (sfx === "shatter") {
      this.playShatter(audio);
      return;
    }
    if (sfx === "extinguish") {
      this.playExtinguish(audio);
      return;
    }
    if (sfx === "ok") {
      this.playGlassChime(audio, [523.25, 659.25, 783.99, 1046.5], 0.068, 0.068, 0.55);
      return;
    }
    if (sfx === "bell") {
      this.playGlassChime(audio, [783.99, 1046.5, 1318.5, 1567.98], 0.09, 0.072, 0.82);
      return;
    }
    if (sfx === "begin") {
      this.playGlassChime(audio, [440, 554.37, 659.25], 0.075, 0.062, 0.48);
      return;
    }
    if (sfx === "end") {
      this.playGlassChime(audio, [523.25, 659.25, 783.99, 987.77, 1046.5], 0.11, 0.068, 0.85);
      return;
    }
    if (sfx === "ding") {
      this.playGlassChime(audio, [783.99, 1174.66], 0.06, 0.064, 0.44);
      return;
    }
    if (sfx === "boost") {
      this.playGlassChime(audio, [659.25, 987.77, 1318.5], 0.055, 0.062, 0.42);
      return;
    }
    if (sfx === "throw") {
      this.playSweep(audio, 260, 720, 0.13, "sine", 0.075);
      return;
    }
    if (sfx === "airshower") {
      this.playNoiseSweep(audio, 0.36, 2800, 1050, 0.085, "bandpass");
      this.playSweep(audio, 540, 1040, 0.18, "sine", 0.045);
      return;
    }
    if (sfx === "quench") {
      this.playNoiseSweep(audio, 0.44, 3400, 460, 0.125, "bandpass");
      this.playSweep(audio, 880, 1480, 0.22, "triangle", 0.062);
      return;
    }
    if (sfx === "overload") {
      this.playSweep(audio, 380, 95, 0.42, "sawtooth", 0.085);
      this.playNoiseSweep(audio, 0.24, 1400, 220, 0.09, "bandpass");
      return;
    }
    if (sfx === "overclock") {
      this.playSweep(audio, 320, 1280, 0.28, "triangle", 0.08);
      this.playGlassChime(audio, [880, 1318.5], 0.08, 0.05, 0.36);
      return;
    }
    if (sfx === "laser") {
      this.playSweep(audio, 1320, 420, 0.15, "triangle", 0.065);
      return;
    }
    if (sfx === "servo") {
      this.playSweep(audio, 210, 420, 0.16, "triangle", 0.055);
      this.playSweep(audio, 420, 280, 0.2, "sine", 0.045, 0.14);
      return;
    }
    if (sfx === "foam") {
      this.playNoiseSweep(audio, 0.48, 680, 2200, 0.13, "bandpass");
      this.playSweep(audio, 180, 500, 0.32, "sine", 0.085);
      return;
    }
    if (sfx === "slip") {
      this.playSlip(audio);
      return;
    }
    if (sfx === "clatter") {
      this.playClatter(audio);
      return;
    }
    if (sfx === "decant") {
      this.playDecant(audio);
      return;
    }
    if (sfx === "door_glass_open" || sfx === "door_glass_close") {
      this.playDoorGlass(audio, sfx === "door_glass_open");
      return;
    }
    if (sfx === "door_fire_open" || sfx === "door_fire_close") {
      this.playDoorFire(audio, sfx === "door_fire_open");
      return;
    }
    if (sfx === "door_airlock_open" || sfx === "door_airlock_close") {
      this.playDoorAirlock(audio, sfx === "door_airlock_open");
      return;
    }
    if (sfx === "door_mag_open" || sfx === "door_mag_close") {
      this.playDoorMag(audio, sfx === "door_mag_open");
      return;
    }
    if (sfx === "safety_on" || sfx === "safety_off") {
      this.playSafetyToggle(audio, sfx === "safety_on");
      return;
    }
    if (sfx === "sand_scoop") {
      this.playSandScoop(audio);
      return;
    }
    if (sfx === "sand_douse") {
      this.playSandDouse(audio);
      return;
    }
    if (sfx === "balance_lock") {
      this.playBalanceLock(audio);
      return;
    }
    if (sfx === "analysis_report") {
      this.playAnalysisReport(audio);
      return;
    }
    if (sfx === "mag_pull") {
      this.playMagPull(audio);
      return;
    }

    const song = SFX_SONGS[sfx];
    if (!song) return;

    song.forEach((freq, i) => {
      const t = audio.currentTime + i * 0.072;
      const osc = audio.createOscillator();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      osc.type = sfx === "bad" || sfx === "fire" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * (sfx === "pop" ? 1.2 : 1.004), t + 0.072);
      filter.type = "lowpass";
      filter.frequency.value = sfx === "bad" || sfx === "fire" ? 1200 : 2800;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.078, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(filter).connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + 0.25);
    });
  }

  private playGlassChime(
    audio: AudioContext,
    notes: readonly number[],
    spacing: number,
    volume: number,
    decay: number,
  ): void {
    const base = audio.currentTime;
    notes.forEach((freq, i) => {
      const t = base + i * spacing;
      // Warm fundamental
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(volume, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + decay + 0.03);

      // Subtle architectural glass overtone (2x harmonic, faster decay)
      const overtone = audio.createOscillator();
      const oGain = audio.createGain();
      overtone.type = "sine";
      overtone.frequency.setValueAtTime(freq * 2, t);
      oGain.gain.setValueAtTime(0.0001, t);
      oGain.gain.linearRampToValueAtTime(volume * 0.22, t + 0.008);
      oGain.gain.exponentialRampToValueAtTime(0.0001, t + decay * 0.45);
      overtone.connect(oGain).connect(this.getOutput(audio));
      overtone.start(t);
      overtone.stop(t + decay * 0.48 + 0.02);
    });
  }

  private playAlarm(audio: AudioContext): void {
    // Refined cleanroom dual-tone klaxon pulse (two smooth pairs)
    const base = audio.currentTime;
    const tones = [
      { delay: 0, start: 740, end: 587, dur: 0.2 },
      { delay: 0.24, start: 740, end: 587, dur: 0.22 },
    ];
    for (const tone of tones) {
      const t = base + tone.delay;
      const osc = audio.createOscillator();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(tone.start, t);
      osc.frequency.setValueAtTime(tone.end, t + tone.dur * 0.5);
      filter.type = "bandpass";
      filter.frequency.value = 920;
      filter.Q.value = 1.4;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.095, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + tone.dur);
      osc.connect(filter).connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + tone.dur + 0.03);
    }
  }

  private playExplosion(audio: AudioContext): void {
    const now = audio.currentTime;

    // 1. Deep sub-bass drop
    const sub = audio.createOscillator();
    const subGain = audio.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(118, now);
    sub.frequency.exponentialRampToValueAtTime(26, now + 0.52);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.28, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.56);
    sub.connect(subGain).connect(this.getOutput(audio));
    sub.start(now);
    sub.stop(now + 0.6);

    // 2. Mid punch body (filtered sawtooth)
    const body = audio.createOscillator();
    const bodyFilter = audio.createBiquadFilter();
    const bodyGain = audio.createGain();
    body.type = "sawtooth";
    body.frequency.setValueAtTime(165, now);
    body.frequency.exponentialRampToValueAtTime(36, now + 0.34);
    bodyFilter.type = "lowpass";
    bodyFilter.frequency.setValueAtTime(520, now);
    bodyFilter.frequency.exponentialRampToValueAtTime(90, now + 0.34);
    bodyGain.gain.setValueAtTime(0.16, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    body.connect(bodyFilter).connect(bodyGain).connect(this.getOutput(audio));
    body.start(now);
    body.stop(now + 0.42);

    // 3. Low-passed noise rumble + debris crackle
    this.playNoiseSweep(audio, 0.54, 620, 90, 0.21, "lowpass");
    this.playNoiseSweep(audio, 0.28, 2600, 720, 0.13, "bandpass", 0.03);
    this.playNoiseSweep(audio, 0.18, 3400, 1100, 0.08, "highpass", 0.11);
  }

  private playShatter(audio: AudioContext): void {
    const now = audio.currentTime;
    // Crisp high-passed glass burst
    this.playNoiseSweep(audio, 0.16, 5600, 2400, 0.14, "highpass");

    // Multiple sparkling resonant glass tinkles
    const shards = [
      { delay: 0.0, freq: 3820, dur: 0.14, vol: 0.058 },
      { delay: 0.025, freq: 4950, dur: 0.12, vol: 0.052 },
      { delay: 0.052, freq: 2940, dur: 0.16, vol: 0.048 },
      { delay: 0.085, freq: 4380, dur: 0.13, vol: 0.042 },
      { delay: 0.125, freq: 3420, dur: 0.15, vol: 0.032 },
    ];
    for (const s of shards) {
      const t = now + s.delay;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(s.freq, t);
      osc.frequency.exponentialRampToValueAtTime(s.freq * 0.94, t + s.dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(s.vol, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + s.dur);
      osc.connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + s.dur + 0.02);
    }
  }

  private playExtinguish(audio: AudioContext): void {
    const now = audio.currentTime;
    // Brief metallic valve click
    this.playSweep(audio, 960, 420, 0.04, "triangle", 0.05);

    // Pressurized CO2 jet hiss (layered highpass + mid air whoosh)
    const duration = 0.42;
    const sampleRate = audio.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = audio.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = audio.createBufferSource();
    src.buffer = buffer;

    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(3200, now);
    filter.frequency.exponentialRampToValueAtTime(1450, now + duration);

    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.028);
    gain.gain.setValueAtTime(0.12, now + duration * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter).connect(gain).connect(this.getOutput(audio));
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  private playSlip(audio: AudioContext): void {
    const now = audio.currentTime;

    // 1. Fast comical wet-slide pitch glide (620Hz -> 140Hz filtered sine + triangle)
    const slideDur = 0.18;
    const filter = audio.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(1250, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + slideDur);

    const slideGain = audio.createGain();
    slideGain.gain.setValueAtTime(0.0001, now);
    slideGain.gain.linearRampToValueAtTime(0.115, now + 0.016);
    slideGain.gain.exponentialRampToValueAtTime(0.0001, now + slideDur);

    const sine = audio.createOscillator();
    sine.type = "sine";
    sine.frequency.setValueAtTime(620, now);
    sine.frequency.exponentialRampToValueAtTime(140, now + slideDur);

    const tri = audio.createOscillator();
    tri.type = "triangle";
    tri.frequency.setValueAtTime(620, now);
    tri.frequency.exponentialRampToValueAtTime(140, now + slideDur);
    const triMix = audio.createGain();
    triMix.gain.value = 0.42;

    sine.connect(filter);
    tri.connect(triMix).connect(filter);
    filter.connect(slideGain).connect(this.getOutput(audio));
    sine.start(now);
    tri.start(now);
    sine.stop(now + slideDur + 0.02);
    tri.stop(now + slideDur + 0.02);

    // Subtle wet sole skid hiss
    this.playNoiseSweep(audio, 0.15, 2200, 620, 0.045, "bandpass");

    // 2. Muffled low body thump (+0.16s delay, 110Hz -> 42Hz)
    const thumpAt = now + 0.16;
    const thumpDur = 0.19;
    const thumpOsc = audio.createOscillator();
    const thumpFilter = audio.createBiquadFilter();
    const thumpGain = audio.createGain();
    thumpOsc.type = "sine";
    thumpOsc.frequency.setValueAtTime(110, thumpAt);
    thumpOsc.frequency.exponentialRampToValueAtTime(42, thumpAt + thumpDur);
    thumpFilter.type = "lowpass";
    thumpFilter.frequency.value = 210;
    thumpGain.gain.setValueAtTime(0.0001, thumpAt);
    thumpGain.gain.linearRampToValueAtTime(0.2, thumpAt + 0.012);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, thumpAt + thumpDur);
    thumpOsc.connect(thumpFilter).connect(thumpGain).connect(this.getOutput(audio));
    thumpOsc.start(thumpAt);
    thumpOsc.stop(thumpAt + thumpDur + 0.03);

    this.playNoiseSweep(audio, 0.09, 340, 85, 0.075, "lowpass", 0.16);
  }

  private playClatter(audio: AudioContext): void {
    const now = audio.currentTime;

    // Short heavy steel tank landing thud
    this.playSweep(audio, 148, 52, 0.12, "sine", 0.145);
    this.playNoiseSweep(audio, 0.07, 920, 210, 0.085, "lowpass");

    // 3 staggered hollow metallic cylinder pings (~520Hz / 890Hz / 1340Hz)
    const bounces = [
      { delay: 0.0, scale: 1.0, detune: 1.0, dur: 0.24 },
      { delay: 0.075, scale: 0.62, detune: 1.028, dur: 0.18 },
      { delay: 0.148, scale: 0.34, detune: 0.982, dur: 0.13 },
    ];
    const partials = [
      { freq: 520, weight: 0.058, wave: "triangle" as OscillatorType },
      { freq: 890, weight: 0.044, wave: "sine" as OscillatorType },
      { freq: 1340, weight: 0.03, wave: "sine" as OscillatorType },
    ];

    for (const bounce of bounces) {
      const t = now + bounce.delay;
      for (const p of partials) {
        const osc = audio.createOscillator();
        const bp = audio.createBiquadFilter();
        const gain = audio.createGain();
        const f = p.freq * bounce.detune;
        osc.type = p.wave;
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(f * 0.975, t + bounce.dur);
        bp.type = "bandpass";
        bp.frequency.value = f;
        bp.Q.value = 3.6;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(p.weight * bounce.scale, t + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + bounce.dur);
        osc.connect(bp).connect(gain).connect(this.getOutput(audio));
        osc.start(t);
        osc.stop(t + bounce.dur + 0.02);
      }
    }
  }

  private playDecant(audio: AudioContext): void {
    const now = audio.currentTime;
    const duration = 0.48;

    // 1. Delicate bandpass-filtered bubbly water trickle
    const sampleRate = audio.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = audio.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      // Gentle bubbly amplitude modulation baked into the trickle texture
      const env = 0.65 + 0.35 * Math.sin((i / sampleRate) * 58);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const src = audio.createBufferSource();
    src.buffer = buffer;

    const trickleFilter = audio.createBiquadFilter();
    trickleFilter.type = "bandpass";
    trickleFilter.Q.value = 3.2;
    trickleFilter.frequency.setValueAtTime(980, now);
    trickleFilter.frequency.exponentialRampToValueAtTime(1920, now + duration);

    const trickleGain = audio.createGain();
    trickleGain.gain.setValueAtTime(0.0001, now);
    trickleGain.gain.linearRampToValueAtTime(0.075, now + 0.05);
    trickleGain.gain.setValueAtTime(0.068, now + duration * 0.72);
    trickleGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(trickleFilter).connect(trickleGain).connect(this.getOutput(audio));
    src.start(now);
    src.stop(now + duration + 0.02);

    // 2. Gentle rising liquid-fill harmonic resonance (380Hz -> 720Hz over ~0.48s)
    const fillOsc = audio.createOscillator();
    const fillGain = audio.createGain();
    fillOsc.type = "sine";
    fillOsc.frequency.setValueAtTime(380, now);
    fillOsc.frequency.exponentialRampToValueAtTime(720, now + duration);
    fillGain.gain.setValueAtTime(0.0001, now);
    fillGain.gain.linearRampToValueAtTime(0.046, now + 0.07);
    fillGain.gain.setValueAtTime(0.04, now + duration * 0.74);
    fillGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    fillOsc.connect(fillGain).connect(this.getOutput(audio));
    fillOsc.start(now);
    fillOsc.stop(now + duration + 0.02);

    // Soft glass flask harmonic overtone
    const overOsc = audio.createOscillator();
    const overGain = audio.createGain();
    overOsc.type = "sine";
    overOsc.frequency.setValueAtTime(760, now);
    overOsc.frequency.exponentialRampToValueAtTime(1440, now + duration);
    overGain.gain.setValueAtTime(0.0001, now);
    overGain.gain.linearRampToValueAtTime(0.014, now + 0.08);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    overOsc.connect(overGain).connect(this.getOutput(audio));
    overOsc.start(now);
    overOsc.stop(now + duration + 0.02);

    // 3. Tiny rising liquid-droplet blips inside the flask neck
    const droplets = [0.07, 0.14, 0.22, 0.3, 0.39];
    droplets.forEach((offset, idx) => {
      const t = now + offset;
      const startF = 430 + idx * 82;
      const osc = audio.createOscillator();
      const g = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(startF, t);
      osc.frequency.exponentialRampToValueAtTime(startF * 1.28, t + 0.042);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.048);
      osc.connect(g).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + 0.055);
    });
  }

  private playDoorGlass(audio: AudioContext, opening: boolean): void {
    // Clean pneumatic/electric glass slide whoosh + soft proximity sensor chime
    this.playShapedNoise(audio, {
      duration: opening ? 0.28 : 0.26,
      startFreq: opening ? 620 : 1850,
      endFreq: opening ? 2100 : 520,
      volume: 0.056,
      filterType: "bandpass",
      q: 2.0,
      attack: 0.035,
    });
    this.playSweep(
      audio,
      opening ? 270 : 390,
      opening ? 410 : 230,
      opening ? 0.22 : 0.2,
      "sine",
      0.022,
    );
    if (opening) {
      this.playGlassChime(audio, [1046.5, 1318.5], 0.055, 0.026, 0.16);
    } else {
      this.playGlassChime(audio, [987.77, 783.99], 0.048, 0.02, 0.13);
      // Soft cushioned rubber gasket close thump
      this.playSweep(audio, 138, 66, 0.075, "sine", 0.042, 0.2);
    }
  }

  private playDoorFire(audio: AudioContext, opening: boolean): void {
    const now = audio.currentTime;
    // Heavy industrial steel fire-door low rumble slide
    this.playShapedNoise(audio, {
      duration: opening ? 0.36 : 0.34,
      startFreq: opening ? 240 : 420,
      endFreq: opening ? 480 : 165,
      volume: 0.088,
      filterType: "bandpass",
      q: 1.3,
      attack: 0.03,
    });

    const rumble = audio.createOscillator();
    const rumbleFilter = audio.createBiquadFilter();
    const rumbleGain = audio.createGain();
    const dur = opening ? 0.34 : 0.31;
    rumble.type = "sawtooth";
    rumble.frequency.setValueAtTime(opening ? 88 : 118, now);
    rumble.frequency.exponentialRampToValueAtTime(opening ? 132 : 58, now + dur);
    rumbleFilter.type = "lowpass";
    rumbleFilter.frequency.value = 260;
    rumbleGain.gain.setValueAtTime(0.0001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.052, now + 0.03);
    rumbleGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    rumble.connect(rumbleFilter).connect(rumbleGain).connect(this.getOutput(audio));
    rumble.start(now);
    rumble.stop(now + dur + 0.02);

    if (opening) {
      // Initial steel latch release click
      this.playSweep(audio, 360, 165, 0.06, "triangle", 0.068);
      this.playSweep(audio, 740, 560, 0.05, "sine", 0.034, 0.015);
    } else {
      // Sturdy metallic latch clunk on close
      const clunkAt = 0.25;
      this.playSweep(audio, 130, 44, 0.13, "sine", 0.135, clunkAt);
      this.playShapedNoise(audio, {
        duration: 0.075,
        startFreq: 1150,
        endFreq: 280,
        volume: 0.085,
        filterType: "bandpass",
        q: 1.8,
        attack: 0.004,
        delay: clunkAt,
      });
      this.playMetallicPartials(audio, [440, 810, 1260], 0.15, 0.04, clunkAt, 4.2);
    }
  }

  private playDoorAirlock(audio: AudioContext, opening: boolean): void {
    // Cleanroom interlock dual-beep
    const notes = opening ? [1174.66, 1567.98] : [1318.5, 987.77];
    const base = audio.currentTime;
    notes.forEach((freq, idx) => {
      const t = base + idx * 0.072;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(opening ? 0.04 : 0.036, t + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);
      osc.connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + 0.08);
    });

    // Pressurized HEPA air hiss release / re-pressurization
    this.playShapedNoise(audio, {
      duration: opening ? 0.32 : 0.24,
      startFreq: opening ? 3400 : 1450,
      endFreq: opening ? 1320 : 2850,
      volume: opening ? 0.075 : 0.058,
      filterType: "bandpass",
      q: 1.1,
      attack: 0.028,
      delay: 0.09,
    });
    if (opening) {
      this.playSweep(audio, 250, 440, 0.12, "sine", 0.034, 0.09);
    } else {
      this.playSweep(audio, 145, 70, 0.09, "sine", 0.058, 0.26);
    }
  }

  private playDoorMag(audio: AudioContext, opening: boolean): void {
    const now = audio.currentTime;
    const dur = opening ? 0.38 : 0.34;

    // Deep resonant electromagnetic thrum
    const sub = audio.createOscillator();
    const harm = audio.createOscillator();
    const filter = audio.createBiquadFilter();
    const gain = audio.createGain();

    sub.type = "sine";
    sub.frequency.setValueAtTime(opening ? 68 : 110, now);
    sub.frequency.exponentialRampToValueAtTime(opening ? 112 : 52, now + dur);

    harm.type = "triangle";
    harm.frequency.setValueAtTime(opening ? 136 : 220, now);
    harm.frequency.exponentialRampToValueAtTime(opening ? 224 : 104, now + dur);

    const harmMix = audio.createGain();
    harmMix.gain.value = 0.4;

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(opening ? 260 : 420, now);
    filter.frequency.exponentialRampToValueAtTime(opening ? 460 : 190, now + dur);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.035);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    sub.connect(filter);
    harm.connect(harmMix).connect(filter);
    filter.connect(gain).connect(this.getOutput(audio));
    sub.start(now);
    harm.start(now);
    sub.stop(now + dur + 0.03);
    harm.stop(now + dur + 0.03);

    if (opening) {
      // Heavy RF-shielded gasket seal release
      this.playSweep(audio, 540, 210, 0.075, "triangle", 0.068);
      this.playShapedNoise(audio, {
        duration: 0.16,
        startFreq: 2100,
        endFreq: 760,
        volume: 0.06,
        filterType: "bandpass",
        q: 1.5,
        attack: 0.012,
      });
    } else {
      // Heavy magnetic seal latch engage
      const lockAt = 0.25;
      this.playSweep(audio, 98, 42, 0.15, "sine", 0.14, lockAt);
      this.playMetallicPartials(audio, [310, 620, 960], 0.18, 0.038, lockAt, 4.5);
    }
  }

  private playSafetyToggle(audio: AudioContext, enabled: boolean): void {
    // Crisp industrial toggle click
    this.playSweep(audio, enabled ? 980 : 760, enabled ? 1420 : 420, 0.035, "triangle", 0.062);
    this.playShapedNoise(audio, {
      duration: 0.032,
      startFreq: 2600,
      endFreq: 1100,
      volume: 0.055,
      filterType: "bandpass",
      q: 2.2,
      attack: 0.003,
    });

    if (enabled) {
      // Airflow / valve ramp-up + subtle confirmation tone
      this.playShapedNoise(audio, {
        duration: 0.36,
        startFreq: 420,
        endFreq: 1720,
        volume: 0.066,
        filterType: "bandpass",
        q: 1.2,
        attack: 0.09,
        delay: 0.03,
      });
      this.playSweep(audio, 220, 440, 0.24, "sine", 0.044, 0.035);
      this.playGlassChime(audio, [659.25, 880], 0.055, 0.034, 0.22);
    } else {
      // Soft spin-down click & airflow decay
      this.playShapedNoise(audio, {
        duration: 0.28,
        startFreq: 1480,
        endFreq: 310,
        volume: 0.052,
        filterType: "bandpass",
        q: 1.2,
        attack: 0.015,
        delay: 0.02,
      });
      this.playSweep(audio, 390, 145, 0.22, "sine", 0.042, 0.025);
    }
  }

  private playSandScoop(audio: AudioContext): void {
    // Soft metal scoop rim tap + dry granular silica rustle
    this.playSweep(audio, 540, 300, 0.045, "triangle", 0.034);
    this.playShapedNoise(audio, {
      duration: 0.27,
      startFreq: 2600,
      endFreq: 4600,
      volume: 0.09,
      filterType: "bandpass",
      q: 1.3,
      attack: 0.03,
      granularHz: 85,
    });
    this.playShapedNoise(audio, {
      duration: 0.16,
      startFreq: 4200,
      endFreq: 2400,
      volume: 0.052,
      filterType: "highpass",
      q: 0.9,
      attack: 0.018,
      delay: 0.08,
      granularHz: 110,
    });
  }

  private playSandDouse(audio: AudioContext): void {
    // Heavy muffled sand smothering thud + dense granular splash + dying ember hiss
    this.playSweep(audio, 128, 46, 0.2, "sine", 0.175);
    this.playShapedNoise(audio, {
      duration: 0.34,
      startFreq: 1950,
      endFreq: 380,
      volume: 0.13,
      filterType: "bandpass",
      q: 0.9,
      attack: 0.016,
      granularHz: 68,
    });
    this.playShapedNoise(audio, {
      duration: 0.22,
      startFreq: 3200,
      endFreq: 1100,
      volume: 0.046,
      filterType: "highpass",
      q: 0.8,
      attack: 0.025,
      delay: 0.08,
    });
  }

  private playBalanceLock(audio: AudioContext): void {
    // Crisp twin-click inserting counterbalance tube
    this.playSweep(audio, 1480, 920, 0.034, "triangle", 0.052, 0);
    this.playSweep(audio, 1660, 1060, 0.034, "triangle", 0.056, 0.072);
    // Solid centrifuge lid latch clunk
    this.playSweep(audio, 250, 98, 0.095, "triangle", 0.095, 0.155);
    this.playMetallicPartials(audio, [720, 1180], 0.11, 0.034, 0.155, 4.0);
    // Brief rotor spin-up whirr
    this.playSweep(audio, 175, 520, 0.24, "sine", 0.042, 0.21);
  }

  private playAnalysisReport(audio: AudioContext): void {
    // Subtle instrument confirmation blip + pleasant crisp 3-note verification chime
    this.playSweep(audio, 1760, 1980, 0.035, "sine", 0.022);
    this.playGlassChime(audio, [659.25, 880.0, 1318.5], 0.075, 0.064, 0.54);
  }

  private playMagPull(audio: AudioContext): void {
    const now = audio.currentTime;

    // 1. Dramatic rising electromagnetic hum with subtle 24Hz field tremor
    const humDur = 0.28;
    const hum = audio.createOscillator();
    const humHarm = audio.createOscillator();
    const lfo = audio.createOscillator();
    const lfoGain = audio.createGain();
    const humFilter = audio.createBiquadFilter();
    const humGain = audio.createGain();

    hum.type = "sawtooth";
    hum.frequency.setValueAtTime(72, now);
    hum.frequency.exponentialRampToValueAtTime(290, now + humDur);

    humHarm.type = "triangle";
    humHarm.frequency.setValueAtTime(144, now);
    humHarm.frequency.exponentialRampToValueAtTime(580, now + humDur);

    lfo.type = "sine";
    lfo.frequency.value = 24;
    lfoGain.gain.value = 18;
    lfo.connect(lfoGain).connect(hum.frequency);

    humFilter.type = "lowpass";
    humFilter.Q.value = 3.2;
    humFilter.frequency.setValueAtTime(240, now);
    humFilter.frequency.exponentialRampToValueAtTime(1350, now + humDur);

    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.linearRampToValueAtTime(0.115, now + 0.05);
    humGain.gain.linearRampToValueAtTime(0.14, now + humDur - 0.03);
    humGain.gain.exponentialRampToValueAtTime(0.0001, now + humDur + 0.04);

    hum.connect(humFilter);
    humHarm.connect(humFilter);
    humFilter.connect(humGain).connect(this.getOutput(audio));
    hum.start(now);
    humHarm.start(now);
    lfo.start(now);
    hum.stop(now + humDur + 0.05);
    humHarm.stop(now + humDur + 0.05);
    lfo.stop(now + humDur + 0.05);

    // 2. Heavy steel-cylinder-on-superconducting-magnet metallic clang at +0.23s
    const clangAt = 0.23;
    this.playSweep(audio, 145, 34, 0.26, "sine", 0.24, clangAt);
    this.playShapedNoise(audio, {
      duration: 0.14,
      startFreq: 2400,
      endFreq: 420,
      volume: 0.15,
      filterType: "bandpass",
      q: 1.4,
      attack: 0.003,
      delay: clangAt,
    });
    this.playMetallicPartials(audio, [490, 845, 1310, 1960], 0.44, 0.052, clangAt, 5.2);
  }

  private playMetallicPartials(
    audio: AudioContext,
    freqs: readonly number[],
    duration: number,
    volume: number,
    delay = 0,
    q = 4.0,
  ): void {
    const t = audio.currentTime + delay;
    freqs.forEach((freq, idx) => {
      const osc = audio.createOscillator();
      const bp = audio.createBiquadFilter();
      const gain = audio.createGain();
      osc.type = idx === 0 ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.975, t + duration);
      bp.type = "bandpass";
      bp.frequency.value = freq;
      bp.Q.value = q;
      const weight = volume * Math.pow(0.76, idx);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(weight, t + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(bp).connect(gain).connect(this.getOutput(audio));
      osc.start(t);
      osc.stop(t + duration + 0.02);
    });
  }

  private playShapedNoise(
    audio: AudioContext,
    opts: {
      duration: number;
      startFreq: number;
      endFreq: number;
      volume: number;
      filterType?: BiquadFilterType;
      q?: number;
      attack?: number;
      delay?: number;
      granularHz?: number;
    },
  ): void {
    const sampleRate = audio.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * opts.duration));
    const buffer = audio.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    const granHz = opts.granularHz ?? 0;
    for (let i = 0; i < frameCount; i++) {
      const mod = granHz > 0 ? 0.55 + 0.45 * Math.sin((i / sampleRate) * granHz * Math.PI * 2) : 1;
      data[i] = (Math.random() * 2 - 1) * mod;
    }

    const src = audio.createBufferSource();
    src.buffer = buffer;

    const filter = audio.createBiquadFilter();
    filter.type = opts.filterType ?? "bandpass";
    if (opts.q !== undefined) filter.Q.value = opts.q;
    const now = audio.currentTime + (opts.delay ?? 0);
    filter.frequency.setValueAtTime(opts.startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + opts.duration);

    const attack = Math.min(opts.duration * 0.45, Math.max(0.003, opts.attack ?? 0.015));
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(opts.volume, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    src.connect(filter).connect(gain).connect(this.getOutput(audio));
    src.start(now);
    src.stop(now + opts.duration + 0.02);
  }

  private playSweep(
    audio: AudioContext,
    startFreq: number,
    endFreq: number,
    duration: number,
    wave: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(startFreq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(this.getOutput(audio));
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private playNoiseSweep(
    audio: AudioContext,
    duration: number,
    startFreq: number,
    endFreq: number,
    volume: number,
    filterType: BiquadFilterType = "bandpass",
    delay = 0,
  ): void {
    const sampleRate = audio.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * duration));
    const buffer = audio.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = audio.createBufferSource();
    src.buffer = buffer;

    const filter = audio.createBiquadFilter();
    filter.type = filterType;
    const now = audio.currentTime + delay;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter).connect(gain).connect(this.getOutput(audio));
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  /**
   * Minimalist architectural ambient lab pulse.
   * Calm low-pass filtered harmonic pad in normal state; shifts into a tense low rhythmic
   * pulse when alertLevel >= 3 or fires are actively burning.
   */
  tickMusic(alertLevel = 0, hazardAlert = false): void {
    if (
      !this.ctx ||
      this.muted ||
      this.paused ||
      this.ctx.state !== "running" ||
      !this.masterGain
    ) {
      return;
    }
    const audio = this.ctx;
    const now = audio.currentTime;
    if (now < this.nextBeat - 0.08) return;

    const tense = alertLevel >= 3 || hazardAlert;
    const start = Math.max(now, this.nextBeat);
    const step = tense ? 0.28 : 0.44;
    this.nextBeat = start + step;

    const playFilteredNote = (
      midi: number,
      volume: number,
      attack: number,
      release: number,
      wave: OscillatorType,
      cutoff: number,
    ): void => {
      const osc = audio.createOscillator();
      const filter = audio.createBiquadFilter();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      filter.type = "lowpass";
      filter.frequency.value = cutoff;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(volume, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + release);
      osc.connect(filter).connect(gain).connect(this.getOutput(audio));
      osc.start(start);
      osc.stop(start + release + 0.04);
    };

    if (tense) {
      // Tense low rhythmic alarm pulse
      const pulseMidi = ALERT_PULSE_NOTES[this.beat % ALERT_PULSE_NOTES.length] ?? 36;
      playFilteredNote(pulseMidi, 0.032, 0.018, 0.24, "triangle", 340);
      if (this.beat % 2 === 0) {
        playFilteredNote(pulseMidi - 12, 0.024, 0.015, 0.26, "sine", 180);
      }
      if (this.beat % 4 === 0) {
        // Subtle muted cleanroom tension ping
        const pingMidi = alertLevel >= 5 ? 77 : 74;
        playFilteredNote(pingMidi, 0.014, 0.015, 0.22, "sine", 1100);
      }
    } else {
      // Calm minimalist daylight lab ambient pulse
      const chord = AMBIENT_CHORDS[Math.floor(this.beat / 8) % AMBIENT_CHORDS.length]!;
      if (this.beat % 8 === 0) {
        for (const midi of chord) {
          playFilteredNote(midi, 0.012, 0.28, 3.3, "sine", 540);
        }
      }
      // Gentle rhythmic sub-pulse on every second step
      if (this.beat % 2 === 0) {
        playFilteredNote(chord[0]!, 0.016, 0.035, 0.42, "sine", 260);
      }
      // Sparse soft glass motif note
      const motif = AMBIENT_MOTIF[this.beat % AMBIENT_MOTIF.length];
      if (motif) {
        playFilteredNote(motif, 0.009, 0.02, 0.72, "sine", 1400);
      }
    }

    this.beat++;
  }
}
