/**
 * S4WN v2 — Dynamic Living Nature Soundscape (Web Audio API)
 *
 * Continuously cross-fades procedural pink-noise nature beds (forest pine breeze,
 * meadow wind, shoreline waves, waterfall rush, mountain gusts) and schedules
 * stereo-panned wildlife calls (songbirds, woodpeckers, meadow crickets) based on
 * the biomes beneath the camera and the active Visual Theme.
 */

import { BiomeWeights } from '../game/AudioEcology';
import { ThemeId } from '../game/VisualThemes';

interface AmbientStem {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

export class NatureAmbience {
  private started = false;
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;
  private stems: {
    forest?: AmbientStem;
    meadow?: AmbientStem;
    water?: AmbientStem;
    waterfall?: AmbientStem;
    mountain?: AmbientStem;
  } = {};
  private lfo: OscillatorNode | null = null;
  private weights: BiomeWeights = { forest: 0.3, meadow: 0.5, water: 0, mountain: 0, waterfall: 0 };
  private theme: ThemeId = 'spring';
  private nextWildlifeSec = 2.5;
  private elapsedSec = 0;

  /** Lazily boot continuous ambient stems once AudioContext is unlocked by a user gesture. */
  start(ctx: AudioContext, dest: AudioNode): void {
    if (this.started) return;
    this.started = true;
    this.ctx = ctx;
    this.dest = dest;

    // 3-second seamless pink-noise loop buffer
    const len = Math.floor(ctx.sampleRate * 3.0);
    const pinkBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      ch[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }

    const makeStem = (type: BiquadFilterType, freq: number, q: number): AmbientStem => {
      const source = ctx.createBufferSource();
      source.buffer = pinkBuf;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      source.start(ctx.currentTime, Math.random() * 2.5);
      return { source, filter, gain };
    };

    this.stems.forest = makeStem('bandpass', 520, 1.1);
    this.stems.meadow = makeStem('lowpass', 290, 0.7);
    this.stems.water = makeStem('bandpass', 720, 0.9);
    this.stems.waterfall = makeStem('lowpass', 1400, 0.5);
    this.stems.mountain = makeStem('bandpass', 950, 2.2);

    // Slow wind-swell LFO gently breathing through forest & water filters
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 160;
    lfo.connect(lfoDepth);
    lfoDepth.connect(this.stems.forest.filter.frequency);
    lfoDepth.connect(this.stems.water.filter.frequency);
    lfo.start();
    this.lfo = lfo;
  }

  /** Update target biome weights & visual theme (smoothly cross-faded). */
  setEcology(weights: BiomeWeights, theme: ThemeId): void {
    this.weights = weights;
    this.theme = theme;
    if (!this.started || !this.ctx) return;

    const now = this.ctx.currentTime;
    const tau = 0.35;
    const windMult = theme === 'winter' ? 1.35 : theme === 'autumn' ? 1.2 : 1.0;

    this.stems.forest?.gain.gain.setTargetAtTime(weights.forest * 0.22 * windMult, now, tau);
    this.stems.meadow?.gain.gain.setTargetAtTime(weights.meadow * 0.14 * windMult, now, tau);
    this.stems.water?.gain.gain.setTargetAtTime(weights.water * 0.20, now, tau);
    this.stems.waterfall?.gain.gain.setTargetAtTime(weights.waterfall * 0.32, now, tau);
    this.stems.mountain?.gain.gain.setTargetAtTime(weights.mountain * 0.18 * windMult, now, tau);
  }

  /** Schedule organic stereo-panned wildlife calls (birds, woodpeckers, crickets). */
  update(dt: number): void {
    if (!this.started || !this.ctx || !this.dest) return;
    this.elapsedSec += dt;
    if (this.elapsedSec < this.nextWildlifeSec) return;

    const isWinter = this.theme === 'winter';
    const isWarm = this.theme === 'dark' || this.theme === 'autumn';
    this.nextWildlifeSec = this.elapsedSec + (isWinter ? 6.5 : 3.2) + Math.random() * 4.5;

    const r = Math.random();
    if (!isWinter && this.weights.forest > 0.18 && r < 0.55) {
      if (this.weights.forest > 0.38 && Math.random() < 0.25) {
        this.playWoodpecker();
      } else {
        this.playSongbird();
      }
    } else if (!isWinter && this.weights.meadow > 0.2 && (isWarm || r >= 0.55)) {
      this.playCricket();
    } else if (!isWinter && this.weights.forest + this.weights.meadow > 0.25) {
      this.playSongbird();
    }
  }

  private createPannedGain(volume: number): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = volume;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = (Math.random() * 2 - 1) * 0.8;
      g.connect(panner);
      panner.connect(this.dest!);
    } else {
      g.connect(this.dest!);
    }
    return g;
  }

  private playSongbird(): void {
    const ctx = this.ctx!;
    const out = this.createPannedGain(0.065 + Math.random() * 0.04);
    const notes = 2 + Math.floor(Math.random() * 3);
    const baseFreq = 2200 + Math.random() * 1100;
    let t = ctx.currentTime;

    for (let i = 0; i < notes; i++) {
      const dur = 0.07 + Math.random() * 0.06;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const f0 = baseFreq * (0.9 + Math.random() * 0.35);
      const f1 = f0 * (Math.random() > 0.5 ? 1.24 : 0.82);
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + dur);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(1.0, t + dur * 0.25);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(env);
      env.connect(out);
      osc.start(t);
      osc.stop(t + dur + 0.01);
      t += dur + 0.05 + Math.random() * 0.05;
    }
  }

  private playWoodpecker(): void {
    const ctx = this.ctx!;
    const out = this.createPannedGain(0.055);
    let t = ctx.currentTime;
    for (let i = 0; i < 5; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620 + Math.random() * 80, t);
      osc.frequency.exponentialRampToValueAtTime(240, t + 0.025);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(1.0, t + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.028);
      osc.connect(env);
      env.connect(out);
      osc.start(t);
      osc.stop(t + 0.035);
      t += 0.055;
    }
  }

  private playCricket(): void {
    const ctx = this.ctx!;
    const out = this.createPannedGain(0.032);
    let t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(4150 + Math.random() * 250, t);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(1.0, t + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      osc.connect(env);
      env.connect(out);
      osc.start(t);
      osc.stop(t + 0.05);
      t += 0.065;
    }
  }

  dispose(): void {
    if (!this.started) return;
    try {
      this.lfo?.stop();
      this.lfo?.disconnect();
    } catch {
      // ignore if already stopped
    }
    for (const stem of Object.values(this.stems)) {
      if (!stem) continue;
      try {
        stem.source.stop();
        stem.source.disconnect();
        stem.filter.disconnect();
        stem.gain.disconnect();
      } catch {
        // ignore
      }
    }
    this.stems = {};
    this.lfo = null;
    this.started = false;
    this.ctx = null;
    this.dest = null;
  }
}
