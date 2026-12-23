/**
 * Master Web Audio Orchestrator for S4WN v3.
 *
 * Manages separate gain buses (`master` -> optional protective compressor,
 * `ui`, `sfx`, `ambience`, `music`), async Ogg Vorbis SFX decoding + cached
 * buffer playback with round-robin variation and micro-pitch humanization,
 * seamless FluidSynth soundtrack streaming (`MedievalMusic`), living biome
 * acoustics (`NatureAmbience`), and spatial world Foley (`AudioEcology`).
 */

import { AUDIO_SFX, versionedAssetUrl } from '../app/AssetManifest';
import {
  type BiomeWeights,
  SoundThrottle,
  computeSpatialMix,
} from '../game/AudioEcology';
import type { ThemeId } from '../game/VisualThemes';
import {
  CombatMusicTracker,
  FOLEY_AUDIO_VARIANTS,
  type MusicTrackId,
  UI_AUDIO_VARIANTS,
  computeHumanPitchRate,
  pickRoundRobinVariant,
} from './AudioCatalog';
import { FOLEY_COOLDOWN_MS, type FoleySoundId, triggerFoleySound } from './FoleySynth';
import { MedievalMusic } from './MedievalMusic';
import { NatureAmbience } from './NatureAmbience';

export class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly variantCursor = new Map<string, number>();
  private readonly pendingLoads = new Map<string, Promise<void>>();
  private pitchCounter = 0;
  private preloadStarted = false;

  private readonly throttle = new SoundThrottle(8);
  private readonly ambience = new NatureAmbience();
  private readonly music = new MedievalMusic();
  private readonly combatTracker = new CombatMusicTracker(2.0, 18.0);

  private _muted = false;
  private volume = 1;
  private sfxVolume = 1;
  private ambienceVolume = 0.65;
  private musicVolume = 0.35;
  private uiVolume = 0.85;

  onTrackChange?: (trackId: MusicTrackId, label: string) => void;

  constructor() {
    this.music.onTrackChange = (trackId, label) => {
      this.onTrackChange?.(trackId, label);
    };
  }

  get muted(): boolean {
    return this._muted;
  }

  get bufferCount(): number {
    return this.buffers.size;
  }

  has(name: string): boolean {
    return this.buffers.has(name);
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      typeof AudioContext !== 'undefined'
        ? AudioContext
        : (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = this._muted ? 0 : this.volume;

    // Protective soft limiter/compressor in real browsers; gracefully skipped in minimal Jest mocks
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -4;
      comp.knee.value = 6;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.14;
      master.connect(comp);
      comp.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    const ui = ctx.createGain();
    ui.gain.value = this.uiVolume;
    ui.connect(master);

    const sfx = ctx.createGain();
    sfx.gain.value = this.sfxVolume;
    sfx.connect(master);

    const ambience = ctx.createGain();
    ambience.gain.value = this.ambienceVolume;
    ambience.connect(master);

    const music = ctx.createGain();
    music.gain.value = this.musicVolume;
    music.connect(master);

    this.ctx = ctx;
    this.masterGain = master;
    this.uiGain = ui;
    this.sfxGain = sfx;
    this.ambienceGain = ambience;
    this.musicGain = music;

    return ctx;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (this.ambienceGain) {
      this.ambience.start(ctx, this.ambienceGain);
    }
    if (this.musicGain) {
      this.music.start(ctx, this.musicGain);
    }
    void this.preloadCoreAudio();
  }

  async preloadCoreAudio(): Promise<void> {
    if (this.preloadStarted) return;
    const ctx = this.ctx;
    if (!ctx || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return;
    }
    this.preloadStarted = true;

    const entries = Object.entries(AUDIO_SFX);
    // Load crisp UI feedback sounds first, then world Foley batches
    const uiEntries = entries.filter(([k]) => k.startsWith('ui_'));
    const foleyEntries = entries.filter(([k]) => !k.startsWith('ui_'));

    await Promise.all(uiEntries.map(([key, url]) => this.load(key, versionedAssetUrl(url))));
    await Promise.all(foleyEntries.map(([key, url]) => this.load(key, versionedAssetUrl(url))));
  }

  async load(name: string, url: string): Promise<void> {
    if (this.buffers.has(name)) return;
    const existing = this.pendingLoads.get(name);
    if (existing) return existing;

    const ctx = this.ensureContext();
    if (!ctx || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return;
    }

    const p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const arr = await res.arrayBuffer();
        if (!this.ctx || this.ctx !== ctx) return;
        const buf = await ctx.decodeAudioData(arr);
        this.buffers.set(name, buf);
      } catch {
        /* Safe fallback to procedural SFX / generated defaults */
      } finally {
        this.pendingLoads.delete(name);
      }
    })();

    this.pendingLoads.set(name, p);
    return p;
  }

  generateTone(
    name: string,
    freq = 440,
    dur = 0.12,
    type: OscillatorType = 'sine',
    volume = 0.3,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sr = ctx.sampleRate || 44100;
    const len = Math.max(64, Math.floor(sr * dur));
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.sin(Math.PI * (i / len)) * Math.exp(-t * 14);
      let s = 0;
      const phase = 2 * Math.PI * freq * t;
      if (type === 'sine') s = Math.sin(phase);
      else if (type === 'triangle') s = (2 / Math.PI) * Math.asin(Math.sin(phase));
      else if (type === 'square') s = Math.sin(phase) >= 0 ? 1 : -1;
      else if (type === 'sawtooth') s = 2 * ((freq * t) % 1) - 1;
      data[i] = s * env * volume;
    }

    this.buffers.set(name, buf);
  }

  /**
   * Populates immediate synchronous fallback buffers for the 6 core UI events
   * (used before async OGG decoding completes and in unit tests).
   */
  generateDefaults(): void {
    this.generateTone('click', 640, 0.055, 'triangle', 0.24);
    this.generateTone('build', 210, 0.14, 'triangle', 0.30);
    this.generateTone('destroy', 135, 0.22, 'triangle', 0.30);
    this.generateTone('select', 784, 0.08, 'sine', 0.22);
    this.generateTone('error', 196, 0.16, 'triangle', 0.25);
    this.generateTone('complete', 587, 0.26, 'sine', 0.28);
  }

  play(name: string, volume = 0.5): AudioBufferSourceNode | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return null;

    let buf: AudioBuffer | undefined;
    let isDecodedOgg = false;

    const uiVariants = (UI_AUDIO_VARIANTS as Record<string, readonly string[] | undefined>)[name];
    if (uiVariants && uiVariants.length > 0) {
      const pick = pickRoundRobinVariant(uiVariants, this.variantCursor, `ui:${name}`);
      if (pick) {
        const candidate = this.buffers.get(pick);
        if (candidate) {
          buf = candidate;
          isDecodedOgg = true;
        }
      }
    }

    if (!buf) {
      buf = this.buffers.get(name);
    }
    if (!buf) return null;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    if (isDecodedOgg && src.playbackRate) {
      src.playbackRate.value = computeHumanPitchRate(this.pitchCounter++, 0.025);
    }

    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, volume));
    src.connect(gain);
    gain.connect(this.uiGain ?? this.masterGain);
    src.start(0);
    return src;
  }

  playSpatial(
    id: FoleySoundId,
    worldX: number,
    worldZ: number,
    camX: number,
    camZ: number,
    camRadius = 24,
    baseVolume = 0.7,
  ): void {
    if (this._muted || !this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;

    const mix = computeSpatialMix(worldX, worldZ, camX, camZ, camRadius);
    if (mix.gain <= 0.03) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cooldown = FOLEY_COOLDOWN_MS[id] ?? 200;
    const durMs = id === 'tree_fall' ? 1400 : 380;
    if (!this.throttle.tryAcquire(id, nowMs, cooldown, durMs)) return;

    const vol = Math.max(0, Math.min(1, baseVolume * mix.gain));
    const variants = FOLEY_AUDIO_VARIANTS[id] ?? [];
    if (variants.length > 0) {
      const pick = pickRoundRobinVariant(variants, this.variantCursor, `foley:${id}`);
      const buf = pick ? this.buffers.get(pick) : undefined;
      if (buf) {
        this.playBufferSpatial(buf, vol, mix.pan);
        return;
      }
    }

    triggerFoleySound(this.ctx, this.sfxGain, id, vol, mix.pan);
  }

  private playBufferSpatial(buf: AudioBuffer, volume: number, pan: number): void {
    const ctx = this.ctx;
    const dest = this.sfxGain ?? this.masterGain;
    if (!ctx || !dest) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    if (src.playbackRate) {
      src.playbackRate.value = computeHumanPitchRate(this.pitchCounter++, 0.045);
    }

    const g = ctx.createGain();
    g.gain.value = volume;

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      src.connect(g);
      g.connect(panner);
      panner.connect(dest);
    } else {
      src.connect(g);
      g.connect(dest);
    }

    src.start(0);
  }

  updateNatureEcology(weights: BiomeWeights, theme: ThemeId): void {
    this.ambience.setEcology(weights, theme);
  }

  updateAmbience(dt: number): void {
    const combatNow = this.combatTracker.tick(dt);
    this.music.setCombatActive(combatNow);
    this.ambience.update(dt);
    this.music.update(dt);
  }

  setNation(nation?: string | null): void {
    this.music.setNation(nation);
  }

  setCombatActive(active: boolean): void {
    this.combatTracker.setImmediate(active);
    this.music.setCombatActive(active);
  }

  reportCombatActivity(intensity = 1.0): void {
    this.combatTracker.reportCombat(intensity);
    this.music.setCombatActive(this.combatTracker.isCombatMusicActive());
  }

  nextMusicTrack(): MusicTrackId {
    this.combatTracker.setImmediate(false);
    return this.music.nextTrack();
  }

  getCurrentTrackId(): MusicTrackId {
    return this.music.getCurrentTrackId();
  }

  getCurrentTrackLabel(): string {
    return this.music.getCurrentTrackLabel();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && !this._muted) {
      this.masterGain.gain.value = this.volume;
    }
  }

  setSfxVolume(v: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, v));
    if (this.sfxGain) this.sfxGain.gain.value = this.sfxVolume;
    if (this.uiGain) this.uiGain.gain.value = Math.max(0, Math.min(1, this.sfxVolume * this.uiVolume));
  }

  setAmbienceVolume(v: number): void {
    this.ambienceVolume = Math.max(0, Math.min(1, v));
    if (this.ambienceGain) this.ambienceGain.gain.value = this.ambienceVolume;
  }

  setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, v));
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
  }

  setMuted(m: boolean): void {
    this._muted = m;
    if (this.masterGain) {
      this.masterGain.gain.value = m ? 0 : this.volume;
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /** Suspend Web Audio in background to save mobile battery and resume seamlessly on return. */
  setBackgrounded(hidden: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (hidden && ctx.state === 'running' && typeof ctx.suspend === 'function') {
      void ctx.suspend().catch(() => {});
    } else if (!hidden && ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {});
    }
  }

  dispose(): void {
    this.music.dispose();
    this.ambience.dispose();
    this.buffers.clear();
    this.pendingLoads.clear();
    this.variantCursor.clear();
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        /* noop */
      }
      this.ctx = null;
    }
    this.masterGain = null;
    this.uiGain = null;
    this.sfxGain = null;
    this.ambienceGain = null;
    this.musicGain = null;
    this.preloadStarted = false;
  }
}
