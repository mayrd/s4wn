/**
 * Living Biome Ecology & Syrinx Birdsong Engine for S4WN v3.
 *
 * Continuously mixes 4 seamless 18-second stereo Ogg Vorbis biome beds
 * (`amb_meadow`, `amb_forest`, `amb_water`, `amb_mountain`) based on the
 * camera's live tile composition and active visual theme, accented by periodic
 * stereo-panned woodland birdsong phrases (`amb_bird_0..3.ogg`).
 *
 * Safely no-ops under test mocks lacking `fetch` / `decodeAudioData`.
 */

import { AUDIO_AMBIENCE, versionedAssetUrl } from '../app/AssetManifest';
import type { BiomeWeights } from '../game/AudioEcology';
import type { ThemeId } from '../game/VisualThemes';
import {
  AMBIENCE_BIRD_KEYS,
  type AmbienceLoopId,
  type BirdCallId,
} from './AudioCatalog';

interface LoopStem {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

const BIOME_STEM_IDS: readonly AmbienceLoopId[] = [
  'amb_meadow',
  'amb_forest',
  'amb_water',
  'amb_mountain',
];

export class NatureAmbience {
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;
  private stems: Partial<Record<AmbienceLoopId, LoopStem>> = {};
  private birdBuffers: Partial<Record<BirdCallId, AudioBuffer>> = {};

  private weights: BiomeWeights = {
    meadow: 0.7,
    forest: 0.25,
    water: 0.05,
    mountain: 0,
    waterfall: 0,
  };
  private theme: ThemeId = 'spring';
  private birdCooldownSec = 3.2;
  private disposed = false;

  private readonly decodedLoops = new Map<AmbienceLoopId, AudioBuffer>();

  start(ctx: AudioContext, dest: AudioNode): void {
    if (this.ctx === ctx) return;
    this.ctx = ctx;
    this.dest = dest;
    this.disposed = false;

    if (typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return;
    }

    for (const id of BIOME_STEM_IDS) {
      void this.loadAndStartStem(ctx, dest, id);
    }
    void this.preloadBirds(ctx);
  }

  setEcology(weights: BiomeWeights, theme: ThemeId): void {
    this.weights = weights;
    this.theme = theme;
    this.applyEcologyMix();
  }

  update(dt: number): void {
    if (!this.ctx || !this.dest || this.disposed || dt <= 0) return;

    this.birdCooldownSec -= dt;
    if (this.birdCooldownSec <= 0) {
      const greenCoverage = this.weights.meadow + this.weights.forest;
      const quietTheme = this.theme === 'dark' || this.theme === 'winter';
      if (!quietTheme && greenCoverage > 0.22) {
        this.triggerBirdPhrase(this.ctx, this.dest);
        const lushness = Math.min(1, greenCoverage);
        this.birdCooldownSec = (9.5 - lushness * 4.5) + Math.random() * 4.2;
      } else {
        this.birdCooldownSec = 6.0;
      }
    }
  }

  private applyEcologyMix(): void {
    if (!this.ctx || this.disposed) return;
    const now = this.ctx.currentTime;
    const tau = 0.65;

    const winterOrDark = this.theme === 'winter' || this.theme === 'dark';
    const meadowMult = winterOrDark ? 0.28 : 1.0;
    const mountainBonus = this.theme === 'winter' ? 0.34 : this.theme === 'dark' ? 0.22 : 0;

    const targets: Record<AmbienceLoopId, number> = {
      amb_meadow: Math.min(1, this.weights.meadow) * 0.48 * meadowMult,
      amb_forest: Math.min(1, this.weights.forest) * 0.56 * (winterOrDark ? 0.45 : 1.0),
      amb_water: Math.min(1, this.weights.water + this.weights.waterfall * 0.75) * 0.60,
      amb_mountain: Math.min(1, this.weights.mountain + mountainBonus) * 0.52,
    };

    for (const id of BIOME_STEM_IDS) {
      const stem = this.stems[id];
      if (!stem) continue;
      this.smoothGain(stem.gain.gain, targets[id], now, tau);
    }
  }

  private async loadAndStartStem(ctx: AudioContext, dest: AudioNode, id: AmbienceLoopId): Promise<void> {
    let buf = this.decodedLoops.get(id);
    if (!buf) {
      try {
        const res = await fetch(versionedAssetUrl(AUDIO_AMBIENCE[id]));
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        if (this.disposed || this.ctx !== ctx) return;
        buf = await ctx.decodeAudioData(arr);
        this.decodedLoops.set(id, buf);
      } catch {
        return;
      }
    }

    if (this.disposed || this.ctx !== ctx || this.stems[id]) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.value = 0.001;

    src.connect(gain);
    gain.connect(dest);
    // Offset slightly per stem so loop cycles stay organic and decorrelated
    const offset = (BIOME_STEM_IDS.indexOf(id) * 3.7) % Math.max(1, buf.duration);
    src.start(ctx.currentTime, offset);

    this.stems[id] = { src, gain };
    this.applyEcologyMix();
  }

  private async preloadBirds(ctx: AudioContext): Promise<void> {
    for (const birdId of AMBIENCE_BIRD_KEYS) {
      if (this.disposed || this.ctx !== ctx) return;
      if (this.birdBuffers[birdId]) continue;
      try {
        const res = await fetch(versionedAssetUrl(AUDIO_AMBIENCE[birdId]));
        if (!res.ok) continue;
        const arr = await res.arrayBuffer();
        if (this.disposed || this.ctx !== ctx) return;
        this.birdBuffers[birdId] = await ctx.decodeAudioData(arr);
      } catch {
        /* ignore network/decode abort cleanly */
      }
    }
  }

  private triggerBirdPhrase(ctx: AudioContext, dest: AudioNode): void {
    const loadedIds = AMBIENCE_BIRD_KEYS.filter((k) => Boolean(this.birdBuffers[k]));
    if (loadedIds.length === 0) return;

    const pick = loadedIds[Math.floor(Math.random() * loadedIds.length)];
    const buf = this.birdBuffers[pick];
    if (!buf) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;

    const g = ctx.createGain();
    g.gain.value = 0.18 + Math.random() * 0.14;

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.random() * 1.4 - 0.7;
      src.connect(g);
      g.connect(panner);
      panner.connect(dest);
    } else {
      src.connect(g);
      g.connect(dest);
    }

    src.start(ctx.currentTime);
  }

  private smoothGain(param: AudioParam, value: number, now: number, tau: number): void {
    const p = param as unknown as {
      setTargetAtTime?: (v: number, t: number, tc: number) => void;
    };
    if (typeof p.setTargetAtTime === 'function') {
      p.setTargetAtTime(value, now, tau);
    } else {
      param.value = value;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const id of BIOME_STEM_IDS) {
      const stem = this.stems[id];
      if (!stem) continue;
      try {
        stem.src.stop();
        stem.src.disconnect();
        stem.gain.disconnect();
      } catch {
        /* noop */
      }
    }
    this.stems = {};
    this.ctx = null;
    this.dest = null;
  }
}
