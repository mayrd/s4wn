/**
 * S4WN Audio System — Web Audio API Sound Manager
 *
 * Manages audio playback: loading, caching, and playing sound effects.
 * All sounds are procedurally generated; no original S4 assets.
 */

import { computeSpatialMix, SoundThrottle, BiomeWeights } from '../game/AudioEcology';
import { ThemeId } from '../game/VisualThemes';
import { FoleySoundId, FOLEY_COOLDOWN_MS, triggerFoleySound } from './FoleySynth';
import { NatureAmbience } from './NatureAmbience';
import { MedievalMusic } from './MedievalMusic';

export class SoundManager {
  private context: AudioContext | null = null;
  private buffers: Map<string, AudioBuffer> = new Map();
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private uiGain: GainNode | null = null;
  private _muted: boolean = false;
  private _sfxVolume: number = 0.85;
  private _ambienceVolume: number = 0.65;
  private _musicVolume: number = 0.35;
  private throttle = new SoundThrottle(8);
  private ambience = new NatureAmbience();
  private music = new MedievalMusic();

  /** Lazily initialize AudioContext (must be called from user gesture). */
  private ensureContext(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    if (!this.context) {
      this.context = new AudioContext();
      this.masterGain = this.context.createGain();
      this.masterGain.gain.value = this._muted ? 0 : 1;
      this.masterGain.connect(this.context.destination);

      this.sfxGain = this.context.createGain();
      this.sfxGain.gain.value = this._sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.ambienceGain = this.context.createGain();
      this.ambienceGain.gain.value = this._ambienceVolume;
      this.ambienceGain.connect(this.masterGain);

      this.musicGain = this.context.createGain();
      this.musicGain.gain.value = this._musicVolume;
      this.musicGain.connect(this.masterGain);

      this.uiGain = this.context.createGain();
      this.uiGain.gain.value = this._sfxVolume;
      this.uiGain.connect(this.masterGain);
    }
    if (this.context.state === 'suspended') {
      void this.context.resume();
    }
    return this.context;
  }

  /** Unlock audio & boot continuous nature soundscape + medieval music on the first user gesture. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.ambienceGain || !this.musicGain) return;
    this.ambience.start(ctx, this.ambienceGain);
    this.music.start(ctx, this.musicGain);
  }

  /* ── Mute & Channel Volumes ──────────────────────────────── */

  get muted(): boolean { return this._muted; }
  get sfxVolume(): number { return this._sfxVolume; }
  get ambienceVolume(): number { return this._ambienceVolume; }
  get musicVolume(): number { return this._musicVolume; }

  toggleMute(): boolean {
    this._muted = !this._muted;
    if (this.masterGain) {
      this.masterGain.gain.value = this._muted ? 0 : 1;
    }
    return this._muted;
  }

  setVolume(volume: number): void {
    if (this.masterGain) {
      this.masterGain.gain.value = Math.max(0, Math.min(1, volume));
    }
  }

  setSfxVolume(volume: number): void {
    this._sfxVolume = Math.max(0, Math.min(1, volume));
    if (this.sfxGain) this.sfxGain.gain.value = this._sfxVolume;
    if (this.uiGain) this.uiGain.gain.value = this._sfxVolume;
  }

  setAmbienceVolume(volume: number): void {
    this._ambienceVolume = Math.max(0, Math.min(1, volume));
    if (this.ambienceGain) this.ambienceGain.gain.value = this._ambienceVolume;
  }

  setMusicVolume(volume: number): void {
    this._musicVolume = Math.max(0, Math.min(1, volume));
    if (this.musicGain) this.musicGain.gain.value = this._musicVolume;
  }

  /* ── Nature Soundscape & Music ───────────────────────────── */

  updateNatureEcology(weights: BiomeWeights, theme: ThemeId): void {
    this.ambience.setEcology(weights, theme);
  }

  updateAmbience(dt: number): void {
    if (this._muted) return;
    this.ambience.update(dt);
    this.music.update(dt);
  }

  /* ── Spatial Medieval Foley ──────────────────────────────── */

  /**
   * Play a spatialized animation/production Foley sound attenuated and panned
   * relative to the camera target. Safe no-op if audio isn't unlocked yet.
   */
  playSpatial(
    id: FoleySoundId,
    worldX: number,
    worldZ: number,
    camX: number,
    camZ: number,
    camRadius: number,
    baseVolume = 0.7,
  ): void {
    if (this._muted || !this.context || !this.sfxGain || this.context.state !== 'running') {
      return;
    }
    const mix = computeSpatialMix(worldX, worldZ, camX, camZ, camRadius);
    if (mix.gain <= 0.02) return;

    const nowMs = performance.now();
    const cooldown = FOLEY_COOLDOWN_MS[id] ?? 200;
    const durMs = id === 'tree_fall' ? 1400 : 380;
    if (!this.throttle.tryAcquire(id, nowMs, cooldown, durMs)) return;

    triggerFoleySound(this.context, this.sfxGain, id, mix.gain * baseVolume, mix.pan);
  }

  /* ── Loading ─────────────────────────────────────────────── */

  /** Load an audio file from a URL and cache it by name. */
  async load(name: string, url: string): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const response = await fetch(url);
    const arrayBuffer = await response.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    this.buffers.set(name, audioBuffer);
  }

  /** Generate a simple synthetic beep/melody — no external files needed. */
  generateTone(name: string, frequency: number, duration: number, type: OscillatorType = 'sine'): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleRate = ctx.sampleRate;
    const length = Math.ceil(sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const envelope = Math.min(1, (length - i) / (sampleRate * 0.05)); // quick fade-out
      let sample = 0;
      switch (type) {
        case 'sine':
          sample = Math.sin(2 * Math.PI * frequency * t);
          break;
        case 'square':
          sample = Math.sin(2 * Math.PI * frequency * t) > 0 ? 1 : -1;
          break;
        case 'triangle':
          sample = 2 * Math.abs(2 * (t * frequency - Math.floor(t * frequency + 0.5))) - 1;
          break;
        case 'sawtooth':
          sample = 2 * (t * frequency - Math.floor(t * frequency)) - 1;
          break;
      }
      data[i] = sample * envelope * 0.3;
    }
    this.buffers.set(name, buffer);
  }

  /** Generate common game sounds procedurally. */
  generateDefaults(): void {
    this.generateTone('click', 800, 0.08, 'sine');
    this.generateTone('build', 440, 0.3, 'triangle');
    this.generateTone('destroy', 220, 0.4, 'sawtooth');
    this.generateTone('select', 660, 0.1, 'sine');
    this.generateTone('error', 200, 0.25, 'square');
    this.generateTone('complete', 523, 0.5, 'sine');  // C5
  }

  /* ── Playback ────────────────────────────────────────────── */

  play(name: string, volume: number = 1.0, loop: boolean = false): AudioBufferSourceNode | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.uiGain) return null;
    const buffer = this.buffers.get(name);
    if (!buffer) {
      console.warn(`SoundManager: buffer "${name}" not found`);
      return null;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;

    const gainNode = ctx.createGain();
    gainNode.gain.value = Math.max(0, Math.min(1, volume));

    source.connect(gainNode);
    gainNode.connect(this.uiGain);

    source.start();
    return source;
  }

  /** Check if a named buffer is loaded. */
  has(name: string): boolean {
    return this.buffers.has(name);
  }

  /** Number of loaded sound buffers. */
  get bufferCount(): number {
    return this.buffers.size;
  }

  /* ── Cleanup ─────────────────────────────────────────────── */

  dispose(): void {
    this.ambience.dispose();
    this.throttle.reset();
    this.buffers.clear();
    if (this.context) {
      void this.context.close();
      this.context = null;
      this.masterGain = null;
      this.sfxGain = null;
      this.ambienceGain = null;
      this.uiGain = null;
    }
  }
}

export const soundManager = new SoundManager();
