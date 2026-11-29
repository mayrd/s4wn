/**
 * S4WN v2 — Deterministic Lockstep Multiplayer Netcode (1v1 PvP & 2P Co-op)
 *
 * Pure TypeScript module (zero Babylon.js imports).
 * Built on top of S4WN's deterministic simulation & ReplayCommand stream:
 * - FNV-1a 32-bit state checksum across tick, buildings, units, resources & blight
 * - LockstepCoordinator with input-delay command scheduling & desync detection
 * - Lightweight WebSocket MultiplayerClient for room-code lobby & turn relay
 */

import { ReplayCommand } from './ReplayLog';

export type MultiplayerMode = 'pvp' | 'coop';

export interface RoomPeerInfo {
  playerId: 1 | 2;
  nation: string;
  ready: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  mode: MultiplayerMode;
  mapSize: number;
  theme: string;
  seed: number;
  peers: RoomPeerInfo[];
  started: boolean;
}

export type NetMessage =
  | { type: 'create_room'; nation: string; mode: MultiplayerMode; mapSize: number; theme: string }
  | { type: 'join_room'; roomCode: string; nation: string }
  | { type: 'room_state'; room: RoomStatePayload; assignedPlayerId: 1 | 2 }
  | { type: 'start_match'; room: RoomStatePayload }
  | { type: 'turn_commands'; tick: number; playerId: 1 | 2; commands: ReplayCommand[]; checksum?: string }
  | { type: 'chat'; from: 1 | 2; text: string }
  | { type: 'error'; message: string };

export interface DesyncReport {
  tick: number;
  localHash: string;
  remoteHash: string;
}

export interface ChecksumInput {
  ticks: number;
  resources: ReadonlyArray<number>;
  buildings: ReadonlyArray<{ index: number; x: number; y: number; hp: number; constructionProgress: number }>;
  units: ReadonlyArray<{ id: number; x: number; y: number; hp: number; ownerId: number }>;
  blightedCount?: number;
}

/** Deterministic FNV-1a 32-bit state hash for lockstep desync detection. */
export function computeStateChecksum(input: ChecksumInput): string {
  let hash = 0x811c9dc5;
  const mix = (n: number) => {
    const v = Math.round(n) | 0;
    hash ^= v & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >> 8) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >> 16) & 0xff;
    hash = Math.imul(hash, 0x01000193);
    hash ^= (v >> 24) & 0xff;
    hash = Math.imul(hash, 0x01000193);
  };

  mix(input.ticks);
  mix(input.blightedCount ?? 0);
  for (let i = 0; i < input.resources.length; i++) {
    mix(input.resources[i] ?? 0);
  }
  mix(input.buildings.length);
  for (const b of input.buildings) {
    mix(b.index);
    mix(b.x * 10);
    mix(b.y * 10);
    mix(b.hp * 10);
    mix(b.constructionProgress * 100);
  }
  mix(input.units.length);
  for (const u of input.units) {
    mix(u.id);
    mix(u.ownerId);
    mix(u.x * 10);
    mix(u.y * 10);
    mix(u.hp * 10);
  }

  return (hash >>> 0).toString(16).padStart(8, '0');
}

export interface ScheduledCommand extends ReplayCommand {
  playerId: 1 | 2;
}

/**
 * Coordinates deterministic lockstep turns between local & remote players.
 * Commands issued at tick `T` are scheduled for `T + inputDelayTicks`.
 */
export class LockstepCoordinator {
  public readonly localPlayerId: 1 | 2;
  public readonly remotePlayerId: 1 | 2;
  public readonly inputDelayTicks: number;

  private pendingLocal: ReplayCommand[] = [];
  private localTurns = new Map<number, ReplayCommand[]>();
  private remoteTurns = new Map<number, ReplayCommand[]>();
  private localChecksums = new Map<number, string>();
  private remoteChecksums = new Map<number, string>();
  public desyncs: DesyncReport[] = [];

  constructor(localPlayerId: 1 | 2, inputDelayTicks = 2) {
    this.localPlayerId = localPlayerId;
    this.remotePlayerId = localPlayerId === 1 ? 2 : 1;
    this.inputDelayTicks = Math.max(0, inputDelayTicks);
  }

  /** Queue a local command to be broadcast for `currentTick + inputDelayTicks`. */
  queueLocalCommand(cmd: ReplayCommand): void {
    this.pendingLocal.push(cmd);
  }

  /**
   * Seal local commands for `currentTick + inputDelayTicks` and return the outgoing
   * NetMessage to transmit to the remote peer.
   */
  flushLocalTurn(currentTick: number, checksum?: string): NetMessage {
    const targetTick = currentTick + this.inputDelayTicks;
    const cmds = this.pendingLocal.map((c) => ({ ...c, tick: targetTick }));
    this.pendingLocal = [];
    this.localTurns.set(targetTick, cmds);
    if (checksum) {
      this.localChecksums.set(currentTick, checksum);
      this.checkForDesync(currentTick);
    }
    return {
      type: 'turn_commands',
      tick: targetTick,
      playerId: this.localPlayerId,
      commands: cmds,
      checksum,
    };
  }

  /** Record an incoming turn bundle from the remote peer. */
  receiveRemoteTurn(tick: number, commands: ReplayCommand[], checksum?: string): void {
    this.remoteTurns.set(tick, commands);
    if (checksum) {
      const checkTick = Math.max(0, tick - this.inputDelayTicks);
      this.remoteChecksums.set(checkTick, checksum);
      this.checkForDesync(checkTick);
    }
  }

  /** True once both local and remote turn bundles exist for `tick` (or tick < inputDelayTicks). */
  canAdvanceTick(tick: number): boolean {
    if (tick < this.inputDelayTicks) return true;
    return this.localTurns.has(tick) && this.remoteTurns.has(tick);
  }

  /** Drain deterministically ordered (player 1 before player 2) commands for `tick`. */
  drainCommandsForTick(tick: number): ScheduledCommand[] {
    const localCmds = (this.localTurns.get(tick) ?? []).map((c) => ({
      ...c,
      playerId: this.localPlayerId,
    }));
    const remoteCmds = (this.remoteTurns.get(tick) ?? []).map((c) => ({
      ...c,
      playerId: this.remotePlayerId,
    }));
    this.localTurns.delete(tick);
    this.remoteTurns.delete(tick);
    return [...localCmds, ...remoteCmds].sort((a, b) => a.playerId - b.playerId);
  }

  private checkForDesync(tick: number): void {
    const lh = this.localChecksums.get(tick);
    const rh = this.remoteChecksums.get(tick);
    if (lh && rh) {
      if (lh !== rh) {
        this.desyncs.push({ tick, localHash: lh, remoteHash: rh });
      }
      this.localChecksums.delete(tick);
      this.remoteChecksums.delete(tick);
    }
  }
}

export interface MinimalSocket {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export interface MultiplayerClientHandlers {
  onRoomState?: (room: RoomStatePayload, playerId: 1 | 2) => void;
  onMatchStart?: (room: RoomStatePayload, playerId: 1 | 2) => void;
  onRemoteTurn?: (tick: number, playerId: 1 | 2, commands: ReplayCommand[], checksum?: string) => void;
  onChat?: (from: 1 | 2, text: string) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

/** Lightweight WebSocket client for S4WN's room-code relay server. */
export class MultiplayerClient {
  private ws: MinimalSocket | null = null;
  public playerId: 1 | 2 = 1;
  public room: RoomStatePayload | null = null;

  constructor(
    private handlers: MultiplayerClientHandlers = {},
    private socketFactory: (url: string) => MinimalSocket = (url) => new WebSocket(url) as unknown as MinimalSocket,
  ) {}

  setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const ws = this.socketFactory(url);
        this.ws = ws;
        ws.onopen = () => resolve();
        ws.onerror = () => {
          const msg = `Cannot connect to relay server (${url})`;
          this.handlers.onError?.(msg);
          reject(new Error(msg));
        };
        ws.onclose = () => {
          this.handlers.onClose?.();
        };
        ws.onmessage = (ev) => {
          this.handleMessage(String(ev.data));
        };
      } catch (err) {
        reject(err);
      }
    });
  }

  private handleMessage(raw: string): void {
    let msg: NetMessage;
    try {
      msg = JSON.parse(raw) as NetMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'room_state':
        this.room = msg.room;
        this.playerId = msg.assignedPlayerId;
        this.handlers.onRoomState?.(msg.room, msg.assignedPlayerId);
        break;
      case 'start_match':
        this.room = msg.room;
        this.handlers.onMatchStart?.(msg.room, this.playerId);
        break;
      case 'turn_commands':
        this.handlers.onRemoteTurn?.(msg.tick, msg.playerId, msg.commands, msg.checksum);
        break;
      case 'chat':
        this.handlers.onChat?.(msg.from, msg.text);
        break;
      case 'error':
        this.handlers.onError?.(msg.message);
        break;
    }
  }

  send(msg: NetMessage): boolean {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  createRoom(nation: string, mode: MultiplayerMode, mapSize: number, theme: string): boolean {
    return this.send({ type: 'create_room', nation, mode, mapSize, theme });
  }

  joinRoom(roomCode: string, nation: string): boolean {
    return this.send({ type: 'join_room', roomCode: roomCode.trim().toUpperCase(), nation });
  }

  startMatch(): boolean {
    if (!this.room) return false;
    return this.send({ type: 'start_match', room: { ...this.room, started: true } });
  }

  sendChat(text: string): boolean {
    return this.send({ type: 'chat', from: this.playerId, text });
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
  }
}
