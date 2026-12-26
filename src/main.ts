/**
 * S4WN v3 — Mobile Isometric Settlers IV (Couch Edition) Entry Point
 *
 * Boots the lightweight Preact portrait HUD immediately and starts the
 * PixiJS 8 IsoGameSession on match start (solo or 2–4P couch room).
 */

import { h, render } from 'preact';
import { errorHandler } from './core/ErrorHandler';
import { SaveManager } from './core/SaveManager';
import {
  MultiplayerClient,
  PlayerSlotId,
  RoomSeatInfo,
  RoomStatePayload,
  resolveDefaultRelayUrl,
} from './core/MultiplayerNetcode';
import { CouchMatchConfig, CouchNation, CouchSeatConfig, SeatPlayerId } from './game/CouchMatchSetup';
import {
  CAMPAIGN_MISSIONS,
  CampaignMissionId,
  loadCompletedCampaignIds,
} from './game/CampaignMissions';
import {
  clearReconnectSession,
  loadReconnectSession,
  saveReconnectSession,
} from './game/CouchCoopActions';
import { GameStore, MapSizeOption } from './app/GameStore';
import { ActiveMpContext, IsoGameSession } from './app/IsoGameSession';
import { MobileDeviceControls } from './app/MobileDeviceControls';
import { i18n } from './i18n/store';
import { tMultiplayerError } from './i18n/gameNames';
import { App, AppErrorBoundary } from './ui/App';
import './ui/styles.css';

errorHandler.init();

const uiRoot = document.getElementById('ui-root');
const store = new GameStore(SaveManager.hasSave());
store.update({ reconnectOffer: loadReconnectSession() });

let session: IsoGameSession | null = null;
let mpClient: MultiplayerClient | null = null;
let bootNonce = 0;

const mobileControls = new MobileDeviceControls({
  onStateChange: (snap) => store.update(snap),
  onFullscreenChange: () => session?.handleViewportResize(),
  onVisibilityChange: (hidden) => session?.handleVisibilityChange(hidden, Date.now()),
  onBackgroundTick: () => {
    session?.stepBackgroundSimulation(Date.now());
  },
  onResume: () => {
    session?.handleVisibilityChange(false, Date.now());
  },
});

store.update(mobileControls.getSnapshot());
(window as unknown as { s4wnMobileControls?: MobileDeviceControls }).s4wnMobileControls =
  mobileControls;
window.addEventListener(
  'pointerdown',
  () => {
    mobileControls.ensureWakeLockOnInteraction();
  },
  { passive: true },
);

function disposeSession(): void {
  if (session) {
    session.dispose();
    session = null;
  }
}

function resetRenderCanvas(): HTMLCanvasElement {
  const existing = document.getElementById('renderCanvas');
  const fresh = document.createElement('canvas');
  fresh.id = 'renderCanvas';
  if (existing && existing.parentNode) {
    existing.parentNode.replaceChild(fresh, existing);
  } else {
    const container = document.getElementById('game-container') ?? document.body;
    container.insertBefore(fresh, container.firstChild);
  }
  return fresh;
}

async function bootSession(
  config: CouchMatchConfig,
  loadSaved = false,
  mpCtx?: ActiveMpContext,
  campaignMissionId?: CampaignMissionId,
): Promise<void> {
  const myNonce = ++bootNonce;
  disposeSession();
  const canvas = resetRenderCanvas();
  mobileControls.setMatchActive(true);

  let next: IsoGameSession | null = null;
  try {
    next = new IsoGameSession(canvas, store, config, loadSaved, mpCtx, campaignMissionId);
    if (myNonce !== bootNonce) {
      next.dispose();
      return;
    }
    session = next;
    const win = window as unknown as {
      sceSession?: IsoGameSession;
      s4wnSession?: IsoGameSession;
    };
    win.sceSession = next;
    win.s4wnSession = next;
    const loadedW = next.loop.map.width;
    const mapSize: MapSizeOption = loadedW <= 60 ? 56 : loadedW >= 84 ? 88 : 72;
    store.update({
      screen: 'playing',
      activeTab: 'none',
      pauseMenuOpen: false,
      outcome: 'playing',
      selectedBuilding: null,
      selectedUnits: null,
      selectedVein: null,
      selectedMountain: null,
      selectedBorderStone: null,
      localPlayerId: (next.loop.localPlayerId as SeatPlayerId) ?? config.localPlayerId ?? 1,
      mapSize,
      campaign: null,
    });
    await next.start();
    if (myNonce !== bootNonce) {
      next.dispose();
      return;
    }
  } catch (err) {
    console.error('SCE: failed to boot session', err);
    if (next) {
      next.dispose();
    }
    if (session === next) {
      session = null;
    }
    if (myNonce === bootNonce) {
      mobileControls.setMatchActive(false);
      store.update({
        screen: 'menu',
        pauseMenuOpen: false,
        outcome: 'playing',
        activeTab: 'none',
        selectedBuilding: null,
        selectedUnits: null,
        hasSave: SaveManager.hasSave(),
        campaign: null,
      });
      store.showToast(i18n.t('m.toast.loadFailed'), 3400);
    }
  }
}

function bootCampaignSession(missionId: CampaignMissionId): Promise<void> {
  const mission = CAMPAIGN_MISSIONS[missionId];
  const seats: CouchSeatConfig[] = mission.hasEnemy
    ? [
        { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
        { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'easy' },
      ]
    : [{ playerId: 1, kind: 'human', nation: 'romans', team: 1 }];
  return bootSession(
    { width: mission.mapSize, height: mission.mapSize, seats, localPlayerId: 1 },
    false,
    undefined,
    missionId,
  );
}

function buildSeatsFromRoom(room: RoomStatePayload): CouchSeatConfig[] {
  if (room.seats && room.seats.length > 0) {
    return room.seats
      .filter((s) => s.kind !== 'empty')
      .map((s) => ({
        playerId: s.playerId,
        kind: s.kind === 'human' ? 'human' : 'ai',
        nation: s.nation,
        team: s.team,
        difficulty: s.difficulty ?? 'normal',
      }));
  }
  return room.peers.map((p) => ({
    playerId: p.playerId,
    kind: 'human',
    nation: (p.nation as CouchNation) || 'romans',
    team: p.team ?? (room.mode === 'coop' ? 1 : p.playerId),
  }));
}

function ensureMpClient(): MultiplayerClient {
  if (mpClient) return mpClient;
  mpClient = new MultiplayerClient({
    onRoomState: (room, playerId) => {
      store.update({
        mpConnected: true,
        mpRoom: room,
        localPlayerId: playerId,
        mpError: null,
        reconnectOffer: null,
      });
      const me = room.peers.find((p) => p.playerId === playerId);
      saveReconnectSession({
        roomCode: room.roomCode,
        playerId,
        nation: ((me?.nation as CouchNation) || store.state.nation) ?? 'romans',
      });
    },
    onMatchStart: (room, playerId) => {
      store.update({
        mpConnected: true,
        mpRoom: room,
        localPlayerId: playerId,
        matchStandings: null,
        latestPing: null,
        mpError: null,
      });
      const seats = buildSeatsFromRoom(room);
      void bootSession(
        {
          width: room.mapSize || 72,
          height: room.mapSize || 72,
          seats,
          localPlayerId: playerId,
          seed: room.seed,
        },
        false,
        { client: mpClient!, room, playerId },
      );
    },
    onRemoteTurn: (tick, playerId, commands, checksum) => {
      session?.receiveRemoteTurn(tick, playerId, commands, checksum);
    },
    onMapPing: (from, x, y, intent, label) => {
      session?.receiveMapPing(from, x, y, label, intent);
    },
    onPeerDisconnected: (playerId) => {
      session?.handlePeerDisconnected(playerId);
    },
    onReturnToLobby: (room) => {
      bootNonce++;
      disposeSession();
      mobileControls.setMatchActive(false);
      store.update({
        screen: 'menu',
        mpRoom: room,
        pauseMenuOpen: false,
        outcome: 'playing',
        activeTab: 'none',
        selectedBuilding: null,
        selectedUnits: null,
        selectedVein: null,
        selectedMountain: null,
        selectedBorderStone: null,
        matchStandings: null,
        latestPing: null,
      });
      store.showToast(i18n.t('m.couch.backInLobby'));
    },
    onSyncRequest: (from) => {
      if (session && mpClient) {
        session.handlePeerReconnected(from);
        mpClient.sendSyncSnapshot(from, session.exportSnapshotJson());
      }
    },
    onSyncSnapshot: (snapshotJson) => {
      session?.applySnapshotJson(snapshotJson);
    },
    onChat: (from, text) => {
      const reading = store.state.activeTab === 'map';
      store.update({
        mpChatLog: [...store.state.mpChatLog.slice(-15), { from, text }],
        mpUnreadChat: reading ? 0 : store.state.mpUnreadChat + 1,
      });
      store.showToast(i18n.t('m.toast.playerChat', { player: from, text }));
    },
    onError: (msg) => {
      const translated = tMultiplayerError(msg);
      store.update({ mpError: translated });
      store.showToast(translated, 3200);
    },
    onClose: () => {
      store.update({ mpConnected: false });
    },
  });
  return mpClient;
}

store.commands = {
  startSoloMatch: (nation, mapSize, aiCount, difficulty) => {
    const aiNations: CouchNation[] = ['vikings', 'mayans', 'romans'].filter((n) => n !== nation) as CouchNation[];
    aiNations.push(nation);
    const seats: CouchSeatConfig[] = [
      { playerId: 1, kind: 'human', nation, team: 1 },
    ];
    for (let i = 0; i < Math.min(3, Math.max(1, aiCount)); i++) {
      seats.push({
        playerId: (i + 2) as SeatPlayerId,
        kind: 'ai',
        nation: aiNations[i % aiNations.length],
        team: i + 2,
        difficulty,
      });
    }
    void bootSession({ width: mapSize, height: mapSize, seats, localPlayerId: 1 });
  },

  startCampaignMission: (missionId) => {
    void bootCampaignSession(missionId);
  },

  startCouchMatch: (seats, mapSize, localPlayerId, seed) => {
    void bootSession({ width: mapSize, height: mapSize, seats, localPlayerId, seed });
  },

  continueSavedGame: () => {
    const saved = SaveManager.load(0);
    if (!saved) {
      store.update({ hasSave: SaveManager.hasSave() });
      store.showToast(i18n.t('m.toast.loadFailed'), 3400);
      return;
    }
    const rawMap = saved.map as { width?: number; height?: number } | undefined;
    const width = typeof rawMap?.width === 'number' && rawMap.width >= 16 ? rawMap.width : 72;
    const height = typeof rawMap?.height === 'number' && rawMap.height >= 16 ? rawMap.height : width;
    const savedNation: CouchNation =
      saved.nation === 'vikings' || saved.nation === 'mayans' ? saved.nation : 'romans';
    const localPlayerId: SeatPlayerId =
      saved.localPlayerId === 2 || saved.localPlayerId === 3 || saved.localPlayerId === 4
        ? saved.localPlayerId
        : 1;
    void bootSession(
      {
        width,
        height,
        seats: [
          { playerId: 1, kind: 'human', nation: savedNation, team: 1 },
          { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
        ],
        localPlayerId,
      },
      true,
    );
  },

  returnToMenu: () => {
    bootNonce++;
    disposeSession();
    mobileControls.setMatchActive(false);
    store.update({
      screen: 'menu',
      pauseMenuOpen: false,
      outcome: 'playing',
      activeTab: 'none',
      selectedBuilding: null,
      selectedUnits: null,
      matchStandings: null,
      latestPing: null,
      hasSave: SaveManager.hasSave(),
      campaign: null,
      completedCampaigns: loadCompletedCampaignIds(),
    });
  },

  setZoom: (z) => session?.setZoom(z),
  focusCastle: () => session?.focusCastle(),
  focusBarracks: () => session?.focusBarracks(),
  focusTower: () => session?.focusTower(),
  focusTile: (x, y) => session?.focusTile(x, y),
  togglePause: () => {
    if (!session) return;
    session.loop.togglePause();
    session.recordUiAction('toggle_pause', { isPaused: session.loop.state.isPaused });
    session.syncStore();
  },
  cycleGameSpeed: () => {
    if (!session) return;
    const speeds = [1, 2, 4];
    const cur = session.loop.state.gameSpeed;
    const idx = speeds.indexOf(cur);
    const next = speeds[(idx === -1 ? 0 : idx + 1) % speeds.length];
    session.loop.state.isPaused = false;
    session.loop.setGameSpeed(next);
    session.recordUiAction('cycle_game_speed', { gameSpeed: next });
    session.syncStore();
  },

  toggleFullscreen: async () => {
    const res = await mobileControls.toggleFullscreen();
    if (!res.supported) {
      store.showToast(i18n.t('m.toast.fullscreenUnsupported'));
    }
  },
  toggleWakeLock: async () => {
    const res = await mobileControls.toggleWakeLock();
    if (!res.supported) {
      store.showToast(i18n.t('m.toast.wakeLockUnsupported'));
    } else {
      store.showToast(i18n.t(res.enabled ? 'm.toast.wakeLockOn' : 'm.toast.wakeLockOff'));
    }
  },

  startPlaceBuilding: (kind) => session?.startPlaceBuilding(kind),
  startPlaceDecoration: (tier) => session?.startPlaceDecoration(tier),
  confirmPlacement: () => session?.confirmPlacement(),
  cancelModes: () => session?.cancelModes(),

  toggleSelectedBuildingPause: () => session?.toggleSelectedBuildingPause(),
  toggleSelectedStorageResource: (resource) => session?.toggleSelectedStorageResource(resource),
  setSelectedStorageAllAllowed: (allowed) => session?.setSelectedStorageAllAllowed(allowed),
  startSetWorkArea: () => session?.startSetWorkArea(),
  recruitFromSelected: (role) => session?.recruitUnit(role),
  garrisonSelectedTower: () => session?.garrisonSelectedTower(),
  ungarrisonSelectedTower: () => session?.ungarrisonSelectedTower(),
  setTowerGarrisonTarget: (sw, bw) => session?.setTowerGarrisonTarget(sw, bw),
  sendTowerSoldierToCastle: (unitId) => session?.sendTowerSoldierToCastle(unitId),
  callCastleSoldierToTower: (unitId) => session?.callCastleSoldierToTower(unitId),
  promoteCastleSoldier: (kind, fromRank) => session?.promoteCastleSoldier(kind, fromRank),
  demolishSelectedBuilding: () => session?.demolishSelectedBuilding(),
  attackSelectedBuilding: (count) => session?.attackSelectedBuilding(count),
  clearSelection: () => session?.clearSelection(),

  selectUnitGroup: (group) => session?.selectUnitGroup(group),
  issueUnitStanceOrStop: (action) => session?.issueUnitAction(action),
  recruitQuickUnit: (role) => session?.recruitUnit(role, -1),
  sendGeologistToSelectedMountain: () => session?.sendGeologistToSelectedMountain(),
  sendScoutToSelectedBorderStone: () => session?.sendScoutToSelectedBorderStone(),
  sendGeologistToTile: (x, y) => session?.sendGeologistToTile(x, y),
  recallHQSpecialist: (kind) => session?.recallHQSpecialist(kind),

  setDistributionPriority: (resource, building, weight) => {
    session?.loop.distribution.setPriority(resource, building, weight);
    session?.recordUiAction('set_distribution_priority', { resource, building, weight });
    session?.syncStore();
  },
  getDistributionSnapshot: () => {
    if (!session) return [];
    return session.loop.distribution.getRules().map((r) => ({
      resource: r.resource,
      building: r.building,
      weight: r.priority,
    }));
  },
  giftResourceToAlly: (toPlayerId, resource, amount) => {
    session?.giftResourceToAlly(toPlayerId, resource, amount);
  },

  togglePingMode: () => {
    store.update({ pingMode: !store.state.pingMode, activeTab: 'none' });
  },
  setPingIntent: (intent) => {
    store.update({ pingIntent: intent, pingMode: true, activeTab: 'none' });
  },
  sendCouchChat: (text) => {
    const clean = text.trim().slice(0, 80);
    if (!clean) return;
    mpClient?.sendChat(clean);
    const localId = store.state.localPlayerId as PlayerSlotId;
    store.update({ mpChatLog: [...store.state.mpChatLog.slice(-15), { from: localId, text: clean }] });
    store.showToast(i18n.t('m.toast.youChat', { text: clean }));
  },
  clearUnreadChat: () => {
    if (store.state.mpUnreadChat !== 0) store.update({ mpUnreadChat: 0 });
  },
  hostCouchRoom: async (nation, mode, mapSize, seats) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.createRoom(nation, mode, mapSize, 'spring', seats);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  joinCouchRoom: async (roomCode, nation) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(roomCode, nation);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  reconnectCouchRoom: async (info) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(info.roomCode, info.nation, info.playerId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cannot reach couch relay';
      store.update({ mpError: tMultiplayerError(msg) });
    }
  },
  dismissReconnectOffer: () => {
    clearReconnectSession();
    store.update({ reconnectOffer: null });
  },
  updateCouchSeats: (seats: RoomSeatInfo[]) => {
    mpClient?.updateSeats(seats);
  },
  updateMyCouchSeat: (patch) => {
    mpClient?.updateMySeat(patch);
  },
  launchCouchRoomMatch: () => {
    mpClient?.startMatch();
  },
  requestCouchRematch: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast(i18n.t('m.couch.waitingRematchHost'));
      return;
    }
    mpClient.requestRematch();
  },
  returnToCouchLobby: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast(i18n.t('m.couch.onlyHostLobby'));
      return;
    }
    mpClient.returnToLobby();
  },
  leaveCouchRoom: () => {
    mpClient?.disconnect();
    mpClient = null;
    clearReconnectSession();
    store.update({
      mpConnected: false,
      mpRoom: null,
      localPlayerId: 1 as PlayerSlotId,
      mpChatLog: [],
      mpUnreadChat: 0,
      mpError: null,
      reconnectOffer: null,
    });
  },

  saveGame: (slot = 0) => session?.saveGame(slot),
  setAudioVolumes: (sfx, ambience, music, muted) => {
    store.update({ sfxVolume: sfx, ambienceVolume: ambience, musicVolume: music, muted });
    if (session) {
      session.sound.setMuted(muted);
      session.sound.setSfxVolume(muted ? 0 : sfx);
      session.sound.setAmbienceVolume(muted ? 0 : ambience);
      session.sound.setMusicVolume(muted ? 0 : music);
    }
  },
  nextMusicTrack: () => {
    if (!session) return;
    session.sound.nextMusicTrack();
    store.update({ musicTrackLabel: session.sound.getCurrentTrackLabel() });
  },
  downloadDebugDump: () => {
    session?.downloadDebugDump();
  },
  reportGitHubIssue: () => {
    session?.openGitHubBugReport();
  },
  getDebugDumpBundle: () => {
    const b = session?.getDebugDumpBundle();
    return b
      ? {
          filename: b.filename,
          issueUrl: b.issueUrl,
          actionCount: b.dump.actionLog.totalRecorded,
          json: b.json,
        }
      : null;
  },
  getMinimapData: () => session?.getMinimapData() ?? null,
};

if (uiRoot) {
  render(h(AppErrorBoundary, { store, children: h(App, { store }) }), uiRoot);
}
