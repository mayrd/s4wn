import {
  MobileDeviceControls,
  WAKELOCK_STORAGE_KEY,
  type WakeLockSentinelLike,
} from '../MobileDeviceControls';

function createFakeTarget() {
  const map = new Map<string, Set<() => void>>();
  return {
    addEventListener(type: string, fn: () => void) {
      let set = map.get(type);
      if (!set) {
        set = new Set();
        map.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: () => void) {
      map.get(type)?.delete(fn);
    },
    dispatch(type: string) {
      for (const fn of map.get(type) ?? []) fn();
    },
  };
}

function createFakeEnv(opts: {
  wakeLock?: boolean;
  fullscreen?: boolean;
  webkitFullscreen?: boolean;
  savedWakeLock?: string | null;
  standalone?: boolean;
  workerThrows?: boolean;
} = {}) {
  const docTarget = createFakeTarget();
  const winTarget = createFakeTarget();
  const storageMap = new Map<string, string>();
  if (opts.savedWakeLock !== undefined && opts.savedWakeLock !== null) {
    storageMap.set(WAKELOCK_STORAGE_KEY, opts.savedWakeLock);
  }

  let fsElement: object | null = null;
  let webkitFsElement: object | null = null;
  const docEl: Record<string, unknown> = {};
  if (opts.fullscreen !== false) {
    docEl.requestFullscreen = jest.fn(async () => {
      fsElement = docEl;
      docTarget.dispatch('fullscreenchange');
    });
  } else if (opts.webkitFullscreen) {
    docEl.webkitRequestFullscreen = jest.fn(async () => {
      webkitFsElement = docEl;
      docTarget.dispatch('webkitfullscreenchange');
    });
  }

  const doc = {
    documentElement: docEl,
    hidden: false,
    visibilityState: 'visible',
    fullscreenEnabled: opts.fullscreen !== false,
    webkitFullscreenEnabled: Boolean(opts.webkitFullscreen),
    get fullscreenElement() {
      return fsElement;
    },
    get webkitFullscreenElement() {
      return webkitFsElement;
    },
    exitFullscreen:
      opts.fullscreen !== false
        ? jest.fn(async () => {
            fsElement = null;
            docTarget.dispatch('fullscreenchange');
          })
        : undefined,
    webkitExitFullscreen: opts.webkitFullscreen
      ? jest.fn(async () => {
          webkitFsElement = null;
          docTarget.dispatch('webkitfullscreenchange');
        })
      : undefined,
    addEventListener: docTarget.addEventListener,
    removeEventListener: docTarget.removeEventListener,
  };

  let intervalCb: (() => void) | null = null;
  let nextIntervalId = 1;
  const win = {
    addEventListener: winTarget.addEventListener,
    removeEventListener: winTarget.removeEventListener,
    setInterval: jest.fn((fn: () => void) => {
      intervalCb = fn;
      return nextIntervalId++;
    }),
    clearInterval: jest.fn(() => {
      intervalCb = null;
    }),
  };

  const sentinels: Array<{
    sentinel: WakeLockSentinelLike;
    target: ReturnType<typeof createFakeTarget>;
    release: jest.Mock;
  }> = [];
  const wakeLockRequest = jest.fn(async () => {
    const t = createFakeTarget();
    const s = {
      released: false,
      release: jest.fn(async () => {
        s.released = true;
        t.dispatch('release');
      }),
      addEventListener: t.addEventListener,
      removeEventListener: t.removeEventListener,
    };
    sentinels.push({ sentinel: s, target: t, release: s.release });
    return s;
  });

  const nav = {
    standalone: Boolean(opts.standalone),
    wakeLock: opts.wakeLock !== false ? { request: wakeLockRequest } : undefined,
  };

  let lastWorker: { onmessage: ((ev: MessageEvent) => void) | null; terminate: jest.Mock } | null = null;
  const createWorker = jest.fn(() => {
    if (opts.workerThrows) throw new Error('CSP blocked');
    lastWorker = { onmessage: null, terminate: jest.fn() };
    return lastWorker;
  });
  const createObjectURL = jest.fn(() => 'blob:test-heartbeat');
  const revokeObjectURL = jest.fn();

  return {
    doc,
    win,
    nav,
    docTarget,
    winTarget,
    storageMap,
    storage: {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storageMap.set(k, v);
      },
    },
    sentinels,
    wakeLockRequest,
    docEl,
    createWorker,
    createObjectURL,
    revokeObjectURL,
    getLastWorker: () => lastWorker,
    fireInterval: () => intervalCb?.(),
  };
}

describe('MobileDeviceControls', () => {
  test('acquires Wake Lock on match start, persists toggle, and re-acquires on visibility return', async () => {
    const env = createFakeEnv({ wakeLock: true, fullscreen: true });
    const onStateChange = jest.fn();
    const onVisibilityChange = jest.fn();
    const onResume = jest.fn();

    const ctrl = new MobileDeviceControls(
      { onStateChange, onVisibilityChange, onResume },
      {
        doc: env.doc as unknown as Document,
        win: env.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: env.nav as unknown as Navigator,
        storage: env.storage,
        createWorker: env.createWorker,
        createObjectURL: env.createObjectURL,
        revokeObjectURL: env.revokeObjectURL,
        matchMedia: () => ({ matches: false }),
      },
    );

    expect(ctrl.getSnapshot().wakeLockSupported).toBe(true);
    expect(ctrl.getSnapshot().wakeLockEnabled).toBe(true);
    expect(ctrl.getSnapshot().wakeLockActive).toBe(false);

    ctrl.setMatchActive(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(env.wakeLockRequest).toHaveBeenCalledTimes(1);
    expect(ctrl.getSnapshot().wakeLockActive).toBe(true);

    // Browser drops wake lock on screen hide -> visibility back acquires again
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.sentinels[0].sentinel.released = true;
    env.sentinels[0].target.dispatch('release');
    env.docTarget.dispatch('visibilitychange');
    expect(ctrl.getSnapshot().wakeLockActive).toBe(false);
    expect(onVisibilityChange).toHaveBeenLastCalledWith(true);

    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.docTarget.dispatch('visibilitychange');
    await Promise.resolve();
    await Promise.resolve();
    expect(env.wakeLockRequest).toHaveBeenCalledTimes(2);
    expect(ctrl.getSnapshot().wakeLockActive).toBe(true);

    // User disables Wake Lock -> persists '0' and releases sentinel
    const toggledOff = await ctrl.toggleWakeLock();
    expect(toggledOff).toEqual({ supported: true, enabled: false, active: false });
    expect(env.storageMap.get(WAKELOCK_STORAGE_KEY)).toBe('0');

    // Gesture retry does nothing while disabled
    ctrl.ensureWakeLockOnInteraction();
    expect(env.wakeLockRequest).toHaveBeenCalledTimes(2);

    // Re-enable -> persists '1' and acquires again
    const toggledOn = await ctrl.toggleWakeLock();
    expect(toggledOn.enabled).toBe(true);
    expect(toggledOn.active).toBe(true);
    expect(env.storageMap.get(WAKELOCK_STORAGE_KEY)).toBe('1');

    // Resume callback fires on focus when visible
    env.winTarget.dispatch('focus');
    expect(onResume).toHaveBeenCalledTimes(1);

    ctrl.dispose();
  });

  test('retries Wake Lock on interaction if initial request rejected, and handles unsupported browsers', async () => {
    const env = createFakeEnv({ wakeLock: true, savedWakeLock: '1' });
    env.wakeLockRequest.mockRejectedValueOnce(new Error('gesture required'));

    const ctrl = new MobileDeviceControls(
      {},
      {
        doc: env.doc as unknown as Document,
        win: env.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: env.nav as unknown as Navigator,
        storage: env.storage,
        createWorker: env.createWorker,
        createObjectURL: env.createObjectURL,
        revokeObjectURL: env.revokeObjectURL,
        matchMedia: () => ({ matches: false }),
      },
    );
    ctrl.setMatchActive(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getSnapshot().wakeLockActive).toBe(false);

    ctrl.ensureWakeLockOnInteraction();
    await Promise.resolve();
    await Promise.resolve();
    expect(ctrl.getSnapshot().wakeLockActive).toBe(true);
    ctrl.dispose();

    const unsupportedEnv = createFakeEnv({ wakeLock: false, fullscreen: false });
    const ctrl2 = new MobileDeviceControls(
      {},
      {
        doc: unsupportedEnv.doc as unknown as Document,
        win: unsupportedEnv.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: unsupportedEnv.nav as unknown as Navigator,
        storage: unsupportedEnv.storage,
        matchMedia: () => ({ matches: false }),
      },
    );
    expect(await ctrl2.toggleWakeLock()).toEqual({ supported: false, enabled: false, active: false });
    expect(await ctrl2.toggleFullscreen()).toEqual({ supported: false, active: false });
    ctrl2.dispose();
  });

  test('toggles standard and webkit fullscreen cleanly and reports state changes', async () => {
    const env = createFakeEnv({ fullscreen: true });
    const onFullscreenChange = jest.fn();
    const ctrl = new MobileDeviceControls(
      { onFullscreenChange },
      {
        doc: env.doc as unknown as Document,
        win: env.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: env.nav as unknown as Navigator,
        storage: env.storage,
        matchMedia: () => ({ matches: true }),
      },
    );
    expect(ctrl.getSnapshot().isStandalonePwa).toBe(true);
    const enter = await ctrl.toggleFullscreen();
    expect(enter).toEqual({ supported: true, active: true });
    expect(onFullscreenChange).toHaveBeenLastCalledWith(true);
    const exit = await ctrl.toggleFullscreen();
    expect(exit).toEqual({ supported: true, active: false });
    expect(onFullscreenChange).toHaveBeenLastCalledWith(false);
    ctrl.dispose();

    const webkitEnv = createFakeEnv({ fullscreen: false, webkitFullscreen: true });
    const ctrlWebkit = new MobileDeviceControls(
      {},
      {
        doc: webkitEnv.doc as unknown as Document,
        win: webkitEnv.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: webkitEnv.nav as unknown as Navigator,
        storage: webkitEnv.storage,
        matchMedia: () => ({ matches: false }),
      },
    );
    expect((await ctrlWebkit.toggleFullscreen()).active).toBe(true);
    expect((await ctrlWebkit.toggleFullscreen()).active).toBe(false);
    ctrlWebkit.dispose();

    const containerEl = {
      requestFullscreen: jest.fn(async () => {
        (containerEnv.doc as { fullscreenElement: object | null }).fullscreenElement = containerEl;
        containerEnv.docTarget.dispatch('fullscreenchange');
      }),
    };
    const containerEnv = createFakeEnv({ fullscreen: true });
    Object.defineProperty(containerEnv.doc, 'fullscreenElement', {
      get: () => containerFs,
      set: (v) => {
        containerFs = v;
      },
      configurable: true,
    });
    let containerFs: object | null = null;
    (containerEnv.doc as unknown as { getElementById: (id: string) => unknown }).getElementById = (
      id: string,
    ) => (id === 'game-container' ? containerEl : null);
    const ctrlContainer = new MobileDeviceControls(
      {},
      {
        doc: containerEnv.doc as unknown as Document,
        win: containerEnv.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: containerEnv.nav as unknown as Navigator,
        storage: containerEnv.storage,
        matchMedia: () => ({ matches: false }),
      },
    );
    expect((await ctrlContainer.toggleFullscreen()).active).toBe(true);
    expect(containerEl.requestFullscreen).toHaveBeenCalledTimes(1);
    expect((containerEnv.docEl.requestFullscreen as jest.Mock | undefined)).not.toHaveBeenCalled();
    ctrlContainer.dispose();
  });

  test('runs Blob Web Worker heartbeat while hidden and falls back to setInterval when Worker throws', () => {
    const env = createFakeEnv({ workerThrows: false });
    const onBackgroundTick = jest.fn();
    const ctrl = new MobileDeviceControls(
      { onBackgroundTick },
      {
        doc: env.doc as unknown as Document,
        win: env.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: env.nav as unknown as Navigator,
        storage: env.storage,
        createWorker: env.createWorker,
        createObjectURL: env.createObjectURL,
        revokeObjectURL: env.revokeObjectURL,
        matchMedia: () => ({ matches: false }),
      },
    );
    ctrl.setMatchActive(true);
    env.doc.hidden = true;
    env.doc.visibilityState = 'hidden';
    env.docTarget.dispatch('visibilitychange');

    expect(env.createWorker).toHaveBeenCalledTimes(1);
    env.getLastWorker()?.onmessage?.({ data: 'tick' } as MessageEvent);
    expect(onBackgroundTick).toHaveBeenCalledTimes(1);

    // Returning visible terminates worker and revokes blob URL
    env.doc.hidden = false;
    env.doc.visibilityState = 'visible';
    env.docTarget.dispatch('visibilitychange');
    expect(env.getLastWorker()?.terminate).toHaveBeenCalledTimes(1);
    expect(env.revokeObjectURL).toHaveBeenCalledWith('blob:test-heartbeat');
    ctrl.dispose();

    // Fallback interval path
    const fbEnv = createFakeEnv({ workerThrows: true });
    const onFbTick = jest.fn();
    const ctrlFb = new MobileDeviceControls(
      { onBackgroundTick: onFbTick },
      {
        doc: fbEnv.doc as unknown as Document,
        win: fbEnv.win as unknown as Window & {
          setInterval: typeof globalThis.setInterval;
          clearInterval: typeof globalThis.clearInterval;
        },
        nav: fbEnv.nav as unknown as Navigator,
        storage: fbEnv.storage,
        createWorker: fbEnv.createWorker,
        createObjectURL: fbEnv.createObjectURL,
        revokeObjectURL: fbEnv.revokeObjectURL,
        matchMedia: () => ({ matches: false }),
      },
    );
    ctrlFb.setMatchActive(true);
    fbEnv.doc.hidden = true;
    fbEnv.doc.visibilityState = 'hidden';
    fbEnv.docTarget.dispatch('visibilitychange');
    fbEnv.fireInterval();
    expect(onFbTick).toHaveBeenCalledTimes(1);
    ctrlFb.dispose();
    expect(fbEnv.win.clearInterval).toHaveBeenCalledTimes(1);
  });
});
