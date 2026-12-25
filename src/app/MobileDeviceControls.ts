/**
 * S4WN v3 — Mobile Device Controls (Wake Lock, Fullscreen & Background Heartbeat)
 *
 * Manages:
 * 1. Screen Wake Lock API (with localStorage preference, release listener, gesture retry & resume re-acquire)
 * 2. Fullscreen API (standard + Safari/WebKit fallback + standalone PWA detection)
 * 3. Background Blob Web Worker heartbeat (with setInterval fallback) so solo/campaign
 *    simulation keeps ticking while Chrome is backgrounded or before Android sleeps.
 */

export const WAKELOCK_STORAGE_KEY = 's4wn_wakelock_enabled';

export interface MobileDeviceStateSnapshot {
  fullscreenSupported: boolean;
  isFullscreen: boolean;
  isStandalonePwa: boolean;
  wakeLockSupported: boolean;
  wakeLockEnabled: boolean;
  wakeLockActive: boolean;
}

export interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
  addEventListener: (type: 'release', listener: () => void) => void;
  removeEventListener?: (type: 'release', listener: () => void) => void;
}

interface WorkerLike {
  onmessage: ((ev: MessageEvent) => void) | null;
  terminate: () => void;
}

interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface MobileDeviceControlsCallbacks {
  onStateChange?: (snapshot: MobileDeviceStateSnapshot) => void;
  onFullscreenChange?: (isFullscreen: boolean) => void;
  onVisibilityChange?: (hidden: boolean) => void;
  onBackgroundTick?: () => void;
  onResume?: () => void;
}

export interface MobileDeviceControlsEnv {
  doc?: Document & {
    webkitFullscreenEnabled?: boolean;
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  win?: Window & {
    setInterval: typeof globalThis.setInterval;
    clearInterval: typeof globalThis.clearInterval;
  };
  nav?: Navigator & {
    standalone?: boolean;
    wakeLock?: {
      request: (type: 'screen') => Promise<WakeLockSentinelLike>;
    };
  };
  storage?: StorageLike | null;
  heartbeatMs?: number;
  createWorker?: (scriptUrl: string) => WorkerLike;
  createObjectURL?: (blob: Blob) => string;
  revokeObjectURL?: (url: string) => void;
  matchMedia?: (query: string) => { matches: boolean };
}

type FullscreenCapableElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export class MobileDeviceControls {
  private readonly doc: (Document & {
    webkitFullscreenEnabled?: boolean;
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  }) | null;
  private readonly win: (Window & {
    setInterval: typeof globalThis.setInterval;
    clearInterval: typeof globalThis.clearInterval;
  }) | null;
  private readonly nav: (Navigator & {
    standalone?: boolean;
    wakeLock?: {
      request: (type: 'screen') => Promise<WakeLockSentinelLike>;
    };
  }) | null;
  private readonly storage: StorageLike | null;
  private readonly heartbeatMs: number;
  private readonly createWorkerFn: ((scriptUrl: string) => WorkerLike) | null;
  private readonly createObjectURLFn: ((blob: Blob) => string) | null;
  private readonly revokeObjectURLFn: ((url: string) => void) | null;
  private readonly matchMediaFn: ((query: string) => { matches: boolean }) | null;

  private readonly fullscreenSupported: boolean;
  private readonly isStandalonePwa: boolean;
  private readonly wakeLockSupported: boolean;

  private isFullscreen = false;
  private wakeLockEnabled = false;
  private wakeLockActive = false;
  private matchActive = false;
  private disposed = false;

  private wakeLockSentinel: WakeLockSentinelLike | null = null;
  private wakeLockRequestInFlight: Promise<boolean> | null = null;
  private worker: WorkerLike | null = null;
  private workerUrl: string | null = null;
  private fallbackIntervalId: ReturnType<typeof setInterval> | number | null = null;

  private readonly callbacks: MobileDeviceControlsCallbacks;

  constructor(callbacks: MobileDeviceControlsCallbacks = {}, env: MobileDeviceControlsEnv = {}) {
    this.callbacks = callbacks;
    this.doc = env.doc ?? (typeof document !== 'undefined' ? document : null);
    this.win = env.win ?? (typeof window !== 'undefined' ? window : null);
    this.nav = env.nav ?? (typeof navigator !== 'undefined' ? navigator : null);
    this.storage = env.storage !== undefined ? env.storage : this.getDefaultStorage();
    this.heartbeatMs = Math.max(50, env.heartbeatMs ?? 250);
    this.createWorkerFn =
      env.createWorker ?? (typeof Worker !== 'undefined' ? (url) => new Worker(url) : null);
    this.createObjectURLFn =
      env.createObjectURL ??
      (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
        ? (blob) => URL.createObjectURL(blob)
        : null);
    this.revokeObjectURLFn =
      env.revokeObjectURL ??
      (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
        ? (url) => URL.revokeObjectURL(url)
        : null);
    this.matchMediaFn =
      env.matchMedia ??
      (this.win && typeof this.win.matchMedia === 'function'
        ? (q) => this.win!.matchMedia(q)
        : null);

    const el = this.getFullscreenTarget();
    this.fullscreenSupported = Boolean(
      this.doc &&
        el &&
        (this.doc.fullscreenEnabled || this.doc.webkitFullscreenEnabled) &&
        (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'),
    );
    this.isStandalonePwa = this.detectStandalone();
    this.wakeLockSupported = Boolean(this.nav?.wakeLock && typeof this.nav.wakeLock.request === 'function');
    this.isFullscreen = this.readFullscreenState();
    this.wakeLockEnabled = this.readSavedWakeLockPref();

    this.attachListeners();
  }

  getSnapshot(): MobileDeviceStateSnapshot {
    return {
      fullscreenSupported: this.fullscreenSupported,
      isFullscreen: this.isFullscreen,
      isStandalonePwa: this.isStandalonePwa,
      wakeLockSupported: this.wakeLockSupported,
      wakeLockEnabled: this.wakeLockEnabled,
      wakeLockActive: this.wakeLockActive,
    };
  }

  setMatchActive(active: boolean): void {
    if (this.disposed) return;
    this.matchActive = active;
    if (active) {
      if (this.wakeLockEnabled && !this.isHidden()) {
        void this.acquireWakeLock();
      }
      if (this.isHidden()) {
        this.startBackgroundTicker();
      }
    } else {
      this.stopBackgroundTicker();
      void this.releaseWakeLock();
    }
    this.emitState();
  }

  async toggleWakeLock(): Promise<{ supported: boolean; enabled: boolean; active: boolean }> {
    if (!this.wakeLockSupported || this.disposed) {
      return { supported: false, enabled: false, active: false };
    }
    this.wakeLockEnabled = !this.wakeLockEnabled;
    this.persistWakeLockPref(this.wakeLockEnabled);

    if (this.wakeLockEnabled) {
      if (!this.isHidden()) {
        await this.acquireWakeLock();
      }
    } else {
      await this.releaseWakeLock();
    }
    this.emitState();
    return {
      supported: true,
      enabled: this.wakeLockEnabled,
      active: this.wakeLockActive,
    };
  }

  ensureWakeLockOnInteraction(): void {
    if (this.disposed) return;
    if (this.matchActive && this.wakeLockEnabled && !this.wakeLockActive && !this.isHidden()) {
      void this.acquireWakeLock();
    }
  }

  private getFullscreenTarget(): FullscreenCapableElement | null {
    return (
      (this.doc?.getElementById?.('game-container') as FullscreenCapableElement | null) ??
      (this.doc?.documentElement as FullscreenCapableElement | null) ??
      null
    );
  }

  async toggleFullscreen(): Promise<{ supported: boolean; active: boolean }> {
    if (!this.fullscreenSupported || !this.doc || this.disposed) {
      return { supported: false, active: this.isFullscreen };
    }
    const el = this.getFullscreenTarget();
    if (!el) {
      return { supported: false, active: this.isFullscreen };
    }
    try {
      if (this.readFullscreenState()) {
        if (typeof this.doc.exitFullscreen === 'function') {
          await this.doc.exitFullscreen();
        } else if (typeof this.doc.webkitExitFullscreen === 'function') {
          await this.doc.webkitExitFullscreen();
        }
      } else if (typeof el.requestFullscreen === 'function') {
        try {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await el.requestFullscreen();
        }
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      /* Browser rejected fullscreen transition (e.g. missing gesture or policy block) */
    }
    this.syncFullscreenState();
    return { supported: true, active: this.isFullscreen };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopBackgroundTicker();
    void this.releaseWakeLock();
    this.detachListeners();
  }

  private getDefaultStorage(): StorageLike | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      return null;
    }
  }

  private readSavedWakeLockPref(): boolean {
    if (!this.wakeLockSupported) return false;
    try {
      const val = this.storage?.getItem(WAKELOCK_STORAGE_KEY);
      if (val === '0') return false;
      return true;
    } catch {
      return true;
    }
  }

  private persistWakeLockPref(enabled: boolean): void {
    try {
      this.storage?.setItem(WAKELOCK_STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      /* Ignore storage quota / privacy mode failures */
    }
  }

  private detectStandalone(): boolean {
    const mediaMatch = (() => {
      try {
        return Boolean(this.matchMediaFn?.('(display-mode: standalone)').matches);
      } catch {
        return false;
      }
    })();
    return mediaMatch || this.nav?.standalone === true;
  }

  private readFullscreenState(): boolean {
    if (!this.doc) return false;
    return Boolean(this.doc.fullscreenElement || this.doc.webkitFullscreenElement);
  }

  private isHidden(): boolean {
    if (!this.doc) return false;
    return this.doc.hidden === true || this.doc.visibilityState === 'hidden';
  }

  private syncFullscreenState(): void {
    const next = this.readFullscreenState();
    if (next !== this.isFullscreen) {
      this.isFullscreen = next;
      this.emitState();
      this.callbacks.onFullscreenChange?.(next);
    }
  }

  private readonly onSentinelRelease = (): void => {
    this.wakeLockSentinel = null;
    if (this.wakeLockActive) {
      this.wakeLockActive = false;
      this.emitState();
    }
  };

  private async acquireWakeLock(): Promise<boolean> {
    if (!this.wakeLockSupported || !this.nav?.wakeLock || this.disposed) return false;
    if (this.wakeLockActive && this.wakeLockSentinel && !this.wakeLockSentinel.released) {
      return true;
    }
    if (this.wakeLockRequestInFlight) {
      return this.wakeLockRequestInFlight;
    }

    const req = (async () => {
      try {
        const sentinel = await this.nav!.wakeLock!.request('screen');
        if (this.disposed || !this.wakeLockEnabled) {
          await sentinel.release().catch(() => {});
          return false;
        }
        this.wakeLockSentinel = sentinel;
        this.wakeLockActive = true;
        sentinel.addEventListener('release', this.onSentinelRelease);
        this.emitState();
        return true;
      } catch {
        this.wakeLockActive = false;
        this.emitState();
        return false;
      } finally {
        this.wakeLockRequestInFlight = null;
      }
    })();

    this.wakeLockRequestInFlight = req;
    return req;
  }

  private async releaseWakeLock(): Promise<void> {
    const sentinel = this.wakeLockSentinel;
    this.wakeLockSentinel = null;
    const wasActive = this.wakeLockActive;
    this.wakeLockActive = false;
    if (sentinel) {
      sentinel.removeEventListener?.('release', this.onSentinelRelease);
      try {
        if (!sentinel.released) {
          await sentinel.release();
        }
      } catch {
        /* Ignore release errors when browser already dropped the lock */
      }
    }
    if (wasActive && !this.disposed) {
      this.emitState();
    }
  }

  private startBackgroundTicker(): void {
    if (this.worker || this.fallbackIntervalId !== null || this.disposed) return;

    if (this.createWorkerFn && this.createObjectURLFn && typeof Blob !== 'undefined') {
      try {
        const code = `const id = setInterval(() => self.postMessage('tick'), ${this.heartbeatMs}); self.onmessage = () => clearInterval(id);`;
        const blob = new Blob([code], { type: 'application/javascript' });
        const url = this.createObjectURLFn(blob);
        const worker = this.createWorkerFn(url);
        worker.onmessage = () => {
          if (!this.disposed && this.matchActive) {
            this.callbacks.onBackgroundTick?.();
          }
        };
        this.worker = worker;
        this.workerUrl = url;
        return;
      } catch {
        /* Fallback to window setInterval below */
      }
    }

    if (this.win) {
      this.fallbackIntervalId = this.win.setInterval(() => {
        if (!this.disposed && this.matchActive) {
          this.callbacks.onBackgroundTick?.();
        }
      }, this.heartbeatMs);
    }
  }

  private stopBackgroundTicker(): void {
    if (this.worker) {
      try {
        this.worker.terminate();
      } catch {
        /* noop */
      }
      this.worker = null;
    }
    if (this.workerUrl) {
      try {
        this.revokeObjectURLFn?.(this.workerUrl);
      } catch {
        /* noop */
      }
      this.workerUrl = null;
    }
    if (this.fallbackIntervalId !== null && this.win) {
      this.win.clearInterval(this.fallbackIntervalId as number & ReturnType<typeof setInterval>);
      this.fallbackIntervalId = null;
    }
  }

  private readonly onFullscreenChangeEvent = (): void => {
    this.syncFullscreenState();
  };

  private readonly onVisibilityChangeEvent = (): void => {
    if (this.disposed) return;
    const hidden = this.isHidden();
    if (hidden) {
      if (this.matchActive) {
        this.startBackgroundTicker();
      }
    } else {
      this.stopBackgroundTicker();
      if (this.matchActive && this.wakeLockEnabled) {
        void this.acquireWakeLock();
      }
    }
    this.callbacks.onVisibilityChange?.(hidden);
  };

  private readonly onResumeEvent = (): void => {
    if (this.disposed || this.isHidden()) return;
    this.stopBackgroundTicker();
    if (this.matchActive && this.wakeLockEnabled) {
      void this.acquireWakeLock();
    }
    this.callbacks.onResume?.();
  };

  private attachListeners(): void {
    this.doc?.addEventListener('fullscreenchange', this.onFullscreenChangeEvent);
    this.doc?.addEventListener('webkitfullscreenchange', this.onFullscreenChangeEvent);
    this.doc?.addEventListener('visibilitychange', this.onVisibilityChangeEvent);
    this.win?.addEventListener('pageshow', this.onResumeEvent);
    this.win?.addEventListener('focus', this.onResumeEvent);
  }

  private detachListeners(): void {
    this.doc?.removeEventListener('fullscreenchange', this.onFullscreenChangeEvent);
    this.doc?.removeEventListener('webkitfullscreenchange', this.onFullscreenChangeEvent);
    this.doc?.removeEventListener('visibilitychange', this.onVisibilityChangeEvent);
    this.win?.removeEventListener('pageshow', this.onResumeEvent);
    this.win?.removeEventListener('focus', this.onResumeEvent);
  }

  private emitState(): void {
    this.callbacks.onStateChange?.(this.getSnapshot());
  }
}
