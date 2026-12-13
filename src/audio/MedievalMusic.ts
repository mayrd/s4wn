/**
 * Streaming Pre-Rendered Medieval & Folk Soundtrack Player for S4WN v3.
 *
 * Plays our offline-rendered FluidSynth GM Ogg Vorbis compositions with:
 * - Faction-personalized track rotation (`romans`, `vikings`, `mayans`, `trojans`, `dark`)
 * - Smooth dual-channel crossfading between tracks (1.6s fade-in / 1.8s fade-out)
 * - Automatic combat tension switch to `music_skirmish_tension` & recovery
 * - Safe fallback / no-op under test mocks or environments lacking `decodeAudioData`
 */

import { AUDIO_MUSIC, versionedAssetUrl } from '../app/AssetManifest';
import {
  type MusicTrackId,
  getFactionMusicPlaylist,
  getTrackLabel,
} from './AudioCatalog';

interface ActiveSlot {
  trackId: MusicTrackId;
  src: AudioBufferSourceNode;
  gain: GainNode;
}

const TRACK_ROTATE_SECONDS = 110; // Switch peacefully after ~1.5-2 loop cycles

export class MedievalMusic {
  private ctx: AudioContext | null = null;
  private dest: AudioNode | null = null;
  private activeSlot: ActiveSlot | null = null;
  private fadingOut: ActiveSlot[] = [];

  private nation: string | null = null;
  private playlist: MusicTrackId[] = getFactionMusicPlaylist(null);
  private playlistIdx = 0;
  private combatActive = false;
  private currentTrackId: MusicTrackId = 'music_romans_pastoral';
  private trackElapsedSec = 0;
  private loadGeneration = 0;
  private disposed = false;

  private readonly decodedCache = new Map<MusicTrackId, AudioBuffer>();
  private readonly loadingPromises = new Map<MusicTrackId, Promise<AudioBuffer | null>>();

  onTrackChange?: (trackId: MusicTrackId, label: string) => void;

  start(ctx: AudioContext, dest: AudioNode): void {
    if (this.ctx === ctx && this.activeSlot) return;
    this.ctx = ctx;
    this.dest = dest;
    this.disposed = false;

    const target = this.resolveDesiredTrack();
    void this.switchToTrack(target);
  }

  setNation(nation?: string | null): void {
    const normalized = nation ?? null;
    if (this.nation === normalized) return;
    this.nation = normalized;
    this.playlist = getFactionMusicPlaylist(this.nation);
    this.playlistIdx = 0;
    this.trackElapsedSec = 0;
    if (this.ctx && !this.disposed && !this.combatActive) {
      void this.switchToTrack(this.resolveDesiredTrack());
    }
  }

  setCombatActive(active: boolean): void {
    if (this.combatActive === active) return;
    this.combatActive = active;
    this.trackElapsedSec = 0;
    if (this.ctx && !this.disposed) {
      void this.switchToTrack(this.resolveDesiredTrack());
    }
  }

  nextTrack(): MusicTrackId {
    if (this.combatActive) {
      this.combatActive = false;
    }
    this.playlistIdx = (this.playlistIdx + 1) % Math.max(1, this.playlist.length);
    this.trackElapsedSec = 0;
    const next = this.resolveDesiredTrack();
    if (this.ctx && !this.disposed) {
      void this.switchToTrack(next);
    } else {
      this.currentTrackId = next;
      this.onTrackChange?.(next, getTrackLabel(next));
    }
    return next;
  }

  getCurrentTrackId(): MusicTrackId {
    return this.currentTrackId;
  }

  getCurrentTrackLabel(): string {
    return getTrackLabel(this.currentTrackId);
  }

  update(dt: number): void {
    if (!this.ctx || this.disposed || dt <= 0) return;

    // Clean up finished crossfade tails safely
    if (this.fadingOut.length > 0) {
      this.fadingOut = this.fadingOut.filter((slot) => slot.gain.gain.value > 0.002);
    }

    if (!this.combatActive && this.playlist.length > 1) {
      this.trackElapsedSec += dt;
      if (this.trackElapsedSec >= TRACK_ROTATE_SECONDS) {
        this.trackElapsedSec = 0;
        this.playlistIdx = (this.playlistIdx + 1) % this.playlist.length;
        void this.switchToTrack(this.resolveDesiredTrack());
      }
    }
  }

  private resolveDesiredTrack(): MusicTrackId {
    if (this.combatActive) return 'music_skirmish_tension';
    return this.playlist[this.playlistIdx % Math.max(1, this.playlist.length)] ?? 'music_menu_theme';
  }

  private async fetchAndDecode(trackId: MusicTrackId): Promise<AudioBuffer | null> {
    const cached = this.decodedCache.get(trackId);
    if (cached) return cached;

    const existing = this.loadingPromises.get(trackId);
    if (existing) return existing;

    const ctx = this.ctx;
    if (
      !ctx ||
      typeof fetch !== 'function' ||
      typeof ctx.decodeAudioData !== 'function'
    ) {
      return null;
    }

    const url = versionedAssetUrl(AUDIO_MUSIC[trackId]);
    const p = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        if (this.disposed || this.ctx !== ctx) return null;
        const buf = await ctx.decodeAudioData(arr);
        this.decodedCache.set(trackId, buf);
        return buf;
      } catch {
        return null;
      } finally {
        this.loadingPromises.delete(trackId);
      }
    })();

    this.loadingPromises.set(trackId, p);
    return p;
  }

  private async switchToTrack(trackId: MusicTrackId): Promise<void> {
    if (this.activeSlot?.trackId === trackId) return;

    const gen = ++this.loadGeneration;
    this.currentTrackId = trackId;
    this.onTrackChange?.(trackId, getTrackLabel(trackId));

    const buf = await this.fetchAndDecode(trackId);
    if (!buf || this.disposed || gen !== this.loadGeneration || !this.ctx || !this.dest) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Crossfade previous track gently out
    if (this.activeSlot) {
      const prev = this.activeSlot;
      this.activeSlot = null;
      this.fadeOutAndStop(prev, now, 1.8);
    }

    // Start new track looped seamlessly
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const gain = ctx.createGain();
    this.setRamp(gain.gain, 0.001, 1.0, now, 1.6);

    src.connect(gain);
    gain.connect(this.dest);
    src.start(now);

    this.activeSlot = { trackId, src, gain };

    // Quietly prefetch the upcoming track so transitions are instant
    const upcoming = this.playlist[(this.playlistIdx + 1) % Math.max(1, this.playlist.length)];
    if (upcoming && upcoming !== trackId && !this.decodedCache.has(upcoming)) {
      void this.fetchAndDecode(upcoming);
    }
  }

  private fadeOutAndStop(slot: ActiveSlot, now: number, durationSec: number): void {
    this.setRamp(slot.gain.gain, Math.max(0.001, slot.gain.gain.value), 0.0001, now, durationSec);
    try {
      slot.src.stop(now + durationSec + 0.05);
    } catch {
      /* noop */
    }
    this.fadingOut.push(slot);
  }

  private setRamp(param: AudioParam, from: number, to: number, now: number, dur: number): void {
    const p = param as unknown as {
      cancelScheduledValues?: (t: number) => void;
      setValueAtTime?: (v: number, t: number) => void;
      linearRampToValueAtTime?: (v: number, t: number) => void;
    };
    if (typeof p.linearRampToValueAtTime === 'function') {
      p.cancelScheduledValues?.(now);
      p.setValueAtTime?.(from, now);
      p.linearRampToValueAtTime(to, now + dur);
    } else {
      param.value = to;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.loadGeneration++;
    if (this.activeSlot) {
      try {
        this.activeSlot.src.stop();
        this.activeSlot.src.disconnect();
        this.activeSlot.gain.disconnect();
      } catch {
        /* noop */
      }
      this.activeSlot = null;
    }
    for (const old of this.fadingOut) {
      try {
        old.src.stop();
        old.src.disconnect();
        old.gain.disconnect();
      } catch {
        /* noop */
      }
    }
    this.fadingOut = [];
    this.ctx = null;
    this.dest = null;
  }
}
