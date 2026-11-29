/**
 * S4WN v2 — Procedural Medieval Background Music Synthesizer (Web Audio API)
 *
 * Plays a gentle, serene Settlers-inspired medieval acoustic harp/lute
 * arpeggio and occasional soft wooden flute phrases in D Dorian mode.
 * 100% original Web Audio synthesis; zero external audio files.
 */

// D Dorian scale frequencies (Hz): D4, E4, F4, G4, A4, B4, C5, D5, E5, F5
const HARP_SCALE = [293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33];
const CHORD_PROGRESSION = [
  [0, 2, 4, 7], // Dm
  [2, 4, 6, 7], // Fmaj7
  [3, 5, 7, 4], // G
  [0, 2, 4, 6], // Dm7
];

export class MedievalMusic {
  private started = false;
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;
  private beatAccum = 0;
  private stepIndex = 0;

  start(ctx: AudioContext, dest: AudioNode): void {
    if (this.started) return;
    this.started = true;
    this.ctx = ctx;
    this.dest = dest;
  }

  update(dt: number): void {
    if (!this.started || !this.ctx || !this.dest || this.ctx.state !== 'running') return;
    this.beatAccum += dt;
    const beatDur = 0.68; // relaxed ~88 BPM medieval pastoral tempo
    if (this.beatAccum < beatDur) return;
    this.beatAccum -= beatDur;

    const bar = Math.floor(this.stepIndex / 8) % CHORD_PROGRESSION.length;
    const beatInBar = this.stepIndex % 8;
    const chord = CHORD_PROGRESSION[bar];

    // Gentle plucked acoustic harp/lute arpeggio
    if (beatInBar < 6) {
      const noteIdx = chord[beatInBar % chord.length];
      const freq = HARP_SCALE[noteIdx] * (beatInBar === 0 ? 0.5 : 1.0);
      this.playHarpNote(freq, beatInBar === 0 ? 0.14 : 0.085);
    }

    // Occasional serene wooden flute melody note on bar accents
    if (beatInBar === 0 || (beatInBar === 4 && Math.random() < 0.65)) {
      const fluteIdx = chord[(beatInBar + bar) % chord.length];
      this.playFluteNote(HARP_SCALE[fluteIdx] * 2.0, 1.35, 0.045);
    }

    this.stepIndex++;
  }

  private playHarpNote(freq: number, volume: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 1.1);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 1.25);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.dest!);
    osc.start(now);
    osc.stop(now + 1.3);
  }

  private playFluteNote(freq: number, duration: number, volume: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.22);
    env.gain.setValueAtTime(volume * 0.85, now + duration * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(env);
    env.connect(this.dest!);
    osc.start(now);
    osc.stop(now + duration + 0.04);
  }

  dispose(): void {
    this.started = false;
    this.ctx = null;
    this.dest = null;
  }
}
