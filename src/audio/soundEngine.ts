import type { SoundEffectId } from "../engine/types.ts";

const SCIFI_BASS = [36, 36, 43, 36, 41, 41, 43, 39];
const SCIFI_ARP = [
  60, 67, 72, 75, 67, 72, 79, 75, 65, 72, 77, 80, 72, 77, 84, 79, 63, 70, 75, 79, 70, 75, 82, 79,
  62, 67, 74, 77, 74, 71, 67, 62,
];

const SFX_SONGS: Partial<Record<SoundEffectId, number[]>> = {
  pour: [285, 388, 326],
  boost: [659, 988, 1319],
  bell: [988, 784, 988, 1319],
  stir: [554, 659],
  stir2: [740, 831],
  tap: [225],
  pop: [490, 738],
  put: [462, 349],
  ding: [784, 1175],
  ok: [659, 830, 988, 1319],
  bad: [240, 166],
  dash: [300, 419],
  tick: [883],
  end: [523, 659, 784, 1047, 784, 1047],
  begin: [523, 659, 784],
  fire: [196, 260, 174],
  switch: [620, 880],
};

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private nextBeat = 0;
  private beat = 0;

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  toggleMuted(): boolean {
    this.muted = !this.muted;
    if (!this.muted) this.play("pop");
    return this.muted;
  }

  resetMusic(): void {
    this.beat = 0;
    this.nextBeat = 0;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx ??= new AudioCtor();
      if (this.ctx.state === "suspended") {
        void this.ctx.resume();
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  play(sfx: SoundEffectId): void {
    const audio = this.ensureContext();
    if (!audio) return;

    if (sfx === "explosion") {
      this.playExplosion(audio);
      return;
    }
    if (sfx === "extinguish") {
      this.playNoiseSweep(audio, 0.32, 1800, 520, 0.12);
      return;
    }
    if (sfx === "throw") {
      this.playSweep(audio, 280, 760, 0.14, "sine", 0.085);
      return;
    }
    if (sfx === "airshower") {
      this.playNoiseSweep(audio, 0.34, 2600, 950, 0.09);
      this.playSweep(audio, 540, 1080, 0.18, "sine", 0.05);
      return;
    }
    if (sfx === "quench") {
      this.playNoiseSweep(audio, 0.42, 3200, 420, 0.13);
      this.playSweep(audio, 880, 1480, 0.22, "triangle", 0.07);
      return;
    }
    if (sfx === "overload") {
      this.playSweep(audio, 420, 120, 0.36, "sawtooth", 0.09);
      return;
    }
    if (sfx === "overclock") {
      this.playSweep(audio, 340, 1360, 0.28, "triangle", 0.09);
      return;
    }
    if (sfx === "shatter") {
      this.playNoiseSweep(audio, 0.24, 4200, 1100, 0.16);
      this.playSweep(audio, 1680, 640, 0.12, "triangle", 0.07);
      return;
    }
    if (sfx === "laser") {
      this.playSweep(audio, 1320, 420, 0.16, "sawtooth", 0.075);
      return;
    }
    if (sfx === "servo") {
      this.playSweep(audio, 210, 440, 0.18, "triangle", 0.065);
      this.playSweep(audio, 440, 290, 0.22, "sine", 0.05, 0.16);
      return;
    }
    if (sfx === "foam") {
      this.playNoiseSweep(audio, 0.45, 720, 2200, 0.14);
      this.playSweep(audio, 190, 520, 0.32, "sine", 0.09);
      return;
    }

    const song = SFX_SONGS[sfx];
    if (!song) return;

    song.forEach((freq, i) => {
      const t = audio.currentTime + i * (sfx === "end" ? 0.16 : 0.079);
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = sfx === "bad" || sfx === "fire" ? "triangle" : "sine";
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * (sfx === "pop" ? 1.28 : 1.005), t + 0.079);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.096, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.27);
    });
  }

  private playExplosion(audio: AudioContext): void {
    const now = audio.currentTime;
    // Low thump
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.36);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.38);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    // Crackle burst
    this.playNoiseSweep(audio, 0.34, 950, 140, 0.18);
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
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private playNoiseSweep(
    audio: AudioContext,
    duration: number,
    startFreq: number,
    endFreq: number,
    volume: number,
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
    filter.type = "bandpass";
    const now = audio.currentTime;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter).connect(gain).connect(audio.destination);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  tickMusic(remainingSeconds: number, hazardAlert = false): void {
    if (!this.ctx || this.muted || this.ctx.state !== "running") return;
    const audio = this.ctx;
    const now = audio.currentTime;
    if (now < this.nextBeat - 0.065) return;

    const start = Math.max(now, this.nextBeat);
    const overdrive = remainingSeconds <= 35;
    const step = overdrive ? 0.145 : 0.178;
    this.nextBeat = start + step;

    const note = (midi: number, volume: number, release: number, wave: OscillatorType): void => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + release);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + release + 0.02);
    };

    const bass = SCIFI_BASS[Math.floor(this.beat / 4) % SCIFI_BASS.length] ?? 36;
    if (this.beat % 2 === 0) note(bass, 0.036, 0.16, "sawtooth");
    const arp = SCIFI_ARP[this.beat % SCIFI_ARP.length];
    if (arp) note(arp + (overdrive ? 12 : 0), overdrive ? 0.018 : 0.015, 0.14, "triangle");
    if (hazardAlert && this.beat % 4 === 0) note(88, 0.02, 0.09, "square");
    this.beat++;
  }
}
