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
  clearReconnectSession,
  loadReconnectSession,
  saveReconnectSession,
} from './game/CouchCoopActions';
import { GameStore, MapSizeOption } from './app/GameStore';
import { ActiveMpContext, IsoGameSession } from './app/IsoGameSession';
import { App } from './ui/App';
import './ui/styles.css';

errorHandler.init();

const uiRoot = document.getElementById('ui-root');
const store = new GameStore(SaveManager.hasSave());
store.update({ reconnectOffer: loadReconnectSession() });

let session: IsoGameSession | null = null;
let mpClient: MultiplayerClient | null = null;

function disposeSession(): void {
  if (session) {
    session.dispose();
    session = null;
  }
}

async function bootSession(
  config: CouchMatchConfig,
  loadSaved = false,
  mpCtx?: ActiveMpContext,
): Promise<void> {
  disposeSession();
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement | null;
  if (!canvas) throw new Error('Missing #renderCanvas');

  const next = new IsoGameSession(canvas, store, config, loadSaved, mpCtx);
  session = next;
  (window as unknown as { s4wnSession?: IsoGameSession }).s4wnSession = next;
  store.update({
    screen: 'playing',
    activeTab: 'none',
    pauseMenuOpen: false,
    outcome: 'playing',
    localPlayerId: config.localPlayerId ?? 1,
    mapSize: (config.width as MapSizeOption) ?? 72,
  });
  await next.start();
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
      store.update({ mpConnected: true, mpRoom: room, localPlayerId: playerId, mpError: null, reconnectOffer: null });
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
      disposeSession();
      store.update({
        screen: 'menu',
        mpRoom: room,
        pauseMenuOpen: false,
        outcome: 'playing',
        activeTab: 'none',
        selectedBuilding: null,
        selectedUnits: null,
        matchStandings: null,
        latestPing: null,
      });
      store.showToast('Back in the couch lobby');
    },
    onSyncRequest: (from) => {
      if (session && mpClient?.playerId === 1) {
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
      store.showToast(`P${from}: ${text}`);
    },
    onError: (msg) => {
      store.update({ mpError: msg });
      store.showToast(msg, 3200);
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

  startCouchMatch: (seats, mapSize, localPlayerId, seed) => {
    void bootSession({ width: mapSize, height: mapSize, seats, localPlayerId, seed });
  },

  continueSavedGame: () => {
    void bootSession(
      {
        width: 72,
        height: 72,
        seats: [
          { playerId: 1, kind: 'human', nation: 'romans', team: 1 },
          { playerId: 2, kind: 'ai', nation: 'vikings', team: 2, difficulty: 'normal' },
        ],
        localPlayerId: 1,
      },
      true,
    );
  },

  returnToMenu: () => {
    disposeSession();
    store.update({
      screen: 'menu',
      pauseMenuOpen: false,
      outcome: 'playing',
      activeTab: 'none',
      selectedBuilding: null,
      selectedUnits: null,
      hasSave: SaveManager.hasSave(),
    });
  },

  setZoom: (z) => session?.setZoom(z),
  focusCastle: () => session?.focusCastle(),
  focusTile: (x, y) => session?.focusTile(x, y),
  togglePause: () => {
    if (!session) return;
    session.loop.togglePause();
    session.syncStore();
  },
  cycleGameSpeed: () => {
    if (!session) return;
    const speeds = [1, 2, 0.5];
    const cur = session.loop.state.gameSpeed;
    const next = speeds[(speeds.indexOf(cur) + 1) % speeds.length];
    session.loop.state.isPaused = false;
    session.loop.setGameSpeed(next);
    session.syncStore();
  },

  startPlaceBuilding: (kind) => session?.startPlaceBuilding(kind),
  startPlaceDecoration: (tier) => session?.startPlaceDecoration(tier),
  startPaveRoad: () => session?.startPaveRoad(),
  confirmPlacement: () => session?.confirmPlacement(),
  cancelModes: () => session?.cancelModes(),

  toggleSelectedBuildingPause: () => session?.toggleSelectedBuildingPause(),
  startSetWorkArea: () => session?.startSetWorkArea(),
  recruitFromSelected: (role) => session?.recruitUnit(role),
  garrisonSelectedTower: () => session?.garrisonSelectedTower(),
  demolishSelectedBuilding: () => session?.demolishSelectedBuilding(),

  selectUnitGroup: (group) => session?.selectUnitGroup(group),
  issueUnitStanceOrStop: (action) => session?.issueUnitAction(action),
  recruitQuickUnit: (role) => session?.recruitUnit(role, -1),

  setDistributionPriority: (resource, building, weight) => {
    session?.loop.distribution.setPriority(resource, building, weight);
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

  togglePingMode: () => {
    store.update({ pingMode: !store.state.pingMode, activeTab: 'none' });
  },
  sendCouchChat: (text) => {
    const clean = text.trim().slice(0, 80);
    if (!clean) return;
    mpClient?.sendChat(clean);
    const localId = store.state.localPlayerId as PlayerSlotId;
    store.update({ mpChatLog: [...store.state.mpChatLog.slice(-15), { from: localId, text: clean }] });
    store.showToast(`You: ${clean}`);
  },
  hostCouchRoom: async (nation, mode, mapSize, seats) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.createRoom(nation, mode, mapSize, 'spring', seats);
    } catch (err) {
      store.update({ mpError: err instanceof Error ? err.message : 'Cannot reach couch relay' });
    }
  },
  joinCouchRoom: async (roomCode, nation) => {
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(roomCode, nation);
    } catch (err) {
      store.update({ mpError: err instanceof Error ? err.message : 'Cannot reach couch relay' });
    }
  },
  reconnectCouchRoom: async () => {
    const offer = store.state.reconnectOffer;
    if (!offer) return;
    store.update({ mpError: null });
    try {
      const client = ensureMpClient();
      await client.connect(resolveDefaultRelayUrl());
      client.joinRoom(offer.roomCode, offer.nation, offer.playerId);
    } catch (err) {
      store.update({ mpError: err instanceof Error ? err.message : 'Cannot reach couch relay' });
    }
  },
  dismissReconnectOffer: () => {
    clearReconnectSession();
    store.update({ reconnectOffer: null });
  },
  setPingIntent: (intent) => {
    store.update({ pingIntent: intent, pingMode: true, activeTab: 'none' });
  },
  giftResourceToAlly: (toPlayerId, resource, amount) => {
    session?.giftResourceToAlly(toPlayerId, resource, amount);
  },
  updateMyCouchSeat: (patch) => {
    mpClient?.updateMySeat(patch);
  },
  requestCouchRematch: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast('Waiting for the host to start a rematch…');
      return;
    }
    mpClient.requestRematch();
  },
  returnToCouchLobby: () => {
    if (!mpClient) return;
    if (mpClient.playerId !== 1) {
      store.showToast('Only the host can return everyone to the lobby');
      return;
    }
    mpClient.returnToLobby();
  },
  clearUnreadChat: () => {
    if (store.state.mpUnreadChat !== 0) store.update({ mpUnreadChat: 0 });
  },
  updateCouchSeats: (seats: RoomSeatInfo[]) => {
    mpClient?.updateSeats(seats);
  },
  launchCouchRoomMatch: () => {
    mpClient?.startMatch();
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
      session.sound.setSfxVolume(muted ? 0 : sfx);
      session.sound.setAmbienceVolume(muted ? 0 : ambience);
      session.sound.setMusicVolume(muted ? 0 : music);
    }
  },
  getMinimapData: () => session?.getMinimapData() ?? null,
};

if (uiRoot) {
  render(h(App, { store }), uiRoot);
}
