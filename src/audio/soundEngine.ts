import type { SoundEffectId } from "../engine/types.ts";

const MELODY_NOTES = [
  76, 79, 0, 81, 79, 0, 76, 74, 72, 0, 69, 72, 0, 76, 0, 0, 74, 77, 0, 81, 0, 77, 74, 0, 71, 74, 79,
  0, 0, 0, 0, 0, 79, 0, 76, 74, 72, 0, 76, 0, 69, 72, 76, 0, 0, 72, 69, 0, 74, 77, 81, 0, 79, 77, 0,
  0, 74, 0, 71, 74, 0, 79, 0, 0,
];
const BASS_ROOTS = [48, 53, 50, 55, 48, 45, 50, 55];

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
  drop: [647],
  fire: [196, 260, 174],
  stun: [310, 210, 145],
  switch: [620, 880],
  unlock: [523, 659, 784, 1047],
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

    const song = SFX_SONGS[sfx];
    if (!song) return;

    song.forEach((freq, i) => {
      const t = audio.currentTime + i * (sfx === "end" ? 0.16 : 0.079);
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = sfx === "bad" || sfx === "fire" || sfx === "stun" ? "triangle" : "sine";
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
    const step = remainingSeconds < 60 ? 0.206 : 0.247;
    this.nextBeat = start + step;

    const root = BASS_ROOTS[Math.floor(this.beat / 8) % BASS_ROOTS.length] ?? 48;
    const note = (midi: number, volume: number, release: number, wave: OscillatorType): void => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + release);
      osc.connect(gain).connect(audio.destination);
      osc.start(start);
      osc.stop(start + release + 0.02);
    };

    if (this.beat % 4 === 0) note(root + (this.beat % 8 === 4 ? 7 : 0), 0.042, 0.39, "triangle");
    if (this.beat % 4 === 2) note(root + 19, 0.016, 0.145, "triangle");
    const melody = MELODY_NOTES[this.beat % MELODY_NOTES.length];
    if (melody) note(melody, 0.023, 0.33, "sine");
    if (hazardAlert && this.beat % 4 === 0) note(84, 0.018, 0.12, "triangle");
    this.beat++;
  }
}
