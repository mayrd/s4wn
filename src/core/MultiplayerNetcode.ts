/**
 * S4WN v3.2 — Deterministic Lockstep Multiplayer Netcode (2–4 Couch Players + AI)
 *
 * Pure TypeScript module (zero rendering imports).
 * Features:
 * - FNV-1a 32-bit state checksum across tick, all players' stockpiles, buildings & units
 * - Multi-peer LockstepCoordinator (2..4 human players) with input-delay, desync detection,
 *   and dynamic peer disconnect/reconnect support (no match freezes when a phone sleeps)
 * - Lightweight WebSocket MultiplayerClient for 4-char room codes, guest faction/ready toggle,
 *   typed ally map pings, ally resource gifting, quick couch chat, reconnect snapshots & rematch
 */

export type PlayerSlotId = 1 | 2 | 3 | 4;
export type PingIntent = 'look' | 'attack' | 'defend' | 'goods';

export interface ReplayCommand {
  tick: number;
  type:
    | 'build_road'
    | 'place_building'
    | 'place_decoration'
    | 'pave_road'
    | 'move_units'
    | 'attack_move'
    | 'patrol_units'
    | 'stop_units'
    | 'recruit_unit'
    | 'set_work_area'
    | 'toggle_pause_building'
    | 'demolish_building'
    | 'garrison_tower'
    | 'gift_resource'
    | 'ping_map';
  payload: Record<string, unknown>;
}

export type MultiplayerMode = 'pvp' | 'coop';

export interface RoomPeerInfo {
  playerId: PlayerSlotId;
  nation: string;
  ready: boolean;
  team?: number;
}

export interface RoomSeatInfo {
  playerId: PlayerSlotId;
  kind: 'human' | 'ai' | 'empty';
  nation: 'romans' | 'vikings' | 'mayans';
  team: number;
  difficulty?: 'easy' | 'normal' | 'hard';
  connected?: boolean;
}

export interface RoomStatePayload {
  roomCode: string;
  mode: MultiplayerMode;
  mapSize: number;
  theme: string;
  seed: number;
  peers: RoomPeerInfo[];
  seats?: RoomSeatInfo[];
  started: boolean;
}

export type NetMessage =
  | { type: 'create_room'; nation: string; mode: MultiplayerMode; mapSize: number; theme: string; seats?: RoomSeatInfo[] }
  | { type: 'join_room'; roomCode: string; nation: string; reconnectPlayerId?: PlayerSlotId }
  | { type: 'update_seats'; seats: RoomSeatInfo[] }
  | { type: 'update_my_seat'; nation?: 'romans' | 'vikings' | 'mayans'; ready?: boolean }
  | { type: 'room_state'; room: RoomStatePayload; assignedPlayerId: PlayerSlotId }
  | { type: 'start_match'; room: RoomStatePayload }
  | { type: 'rematch' }
  | { type: 'return_to_lobby'; room?: RoomStatePayload }
  | { type: 'peer_disconnected'; playerId: PlayerSlotId }
  | { type: 'turn_commands'; tick: number; playerId: PlayerSlotId; commands: ReplayCommand[]; checksum?: string }
  | { type: 'ping_map'; from: PlayerSlotId; x: number; y: number; intent?: PingIntent; label?: string }
  | { type: 'sync_request'; from: PlayerSlotId }
  | { type: 'sync_snapshot'; to: PlayerSlotId; snapshotJson: string }
  | { type: 'chat'; from: PlayerSlotId; text: string }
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
  playerId: PlayerSlotId;
}

/**
 * Coordinates deterministic lockstep turns across 2–4 human peers.
 * Commands issued at tick `T` are scheduled for `T + inputDelayTicks`.
 */
export class LockstepCoordinator {
  public readonly localPlayerId: PlayerSlotId;
  public readonly remotePlayerIds: PlayerSlotId[];
  public remotePlayerId: PlayerSlotId;
  public readonly inputDelayTicks: number;

  private pendingLocal: ReplayCommand[] = [];
  private localTurns = new Map<number, ReplayCommand[]>();
  private remoteTurns = new Map<PlayerSlotId, Map<number, ReplayCommand[]>>();
  private localChecksums = new Map<number, string>();
  private remoteChecksums = new Map<number, string>();
  public desyncs: DesyncReport[] = [];

  constructor(
    localPlayerId: PlayerSlotId,
    inputDelayTicks = 2,
    allHumanPlayerIds?: PlayerSlotId[],
  ) {
    this.localPlayerId = localPlayerId;
    const peers = allHumanPlayerIds && allHumanPlayerIds.length > 0
      ? allHumanPlayerIds
      : ([1, 2] as PlayerSlotId[]);
    this.remotePlayerIds = peers.filter((id) => id !== localPlayerId);
    this.remotePlayerId = this.remotePlayerIds[0] ?? (localPlayerId === 1 ? 2 : 1);
    this.inputDelayTicks = Math.max(0, inputDelayTicks);
    for (const rid of this.remotePlayerIds) {
      this.remoteTurns.set(rid, new Map());
    }
  }

  /** Remove a disconnected remote peer so remaining players don't stall on its turns. */
  removeRemotePeer(playerId: PlayerSlotId): void {
    const idx = this.remotePlayerIds.indexOf(playerId);
    if (idx >= 0) {
      this.remotePlayerIds.splice(idx, 1);
    }
    this.remoteTurns.delete(playerId);
    this.remotePlayerId = this.remotePlayerIds[0] ?? (this.localPlayerId === 1 ? 2 : 1);
  }

  /** Re-add a reconnected remote peer cleanly to the lockstep turn barrier. */
  addRemotePeer(playerId: PlayerSlotId): void {
    if (playerId === this.localPlayerId) return;
    if (!this.remotePlayerIds.includes(playerId)) {
      this.remotePlayerIds.push(playerId);
    }
    if (!this.remoteTurns.has(playerId)) {
      this.remoteTurns.set(playerId, new Map());
    }
    this.remotePlayerId = this.remotePlayerIds[0] ?? playerId;
  }

  /**
   * Re-align after applying a host snapshot at `tick` (reconnect flow).
   * Drops stale buckets and seeds empty turns for the in-flight input-delay window so the
   * rejoining peer never deadlocks waiting for bundles that were broadcast while it was offline.
   */
  resyncFromTick(tick: number): void {
    this.pendingLocal = [];
    for (const t of Array.from(this.localTurns.keys())) {
      if (t < tick) this.localTurns.delete(t);
    }
    for (let t = tick; t < tick + this.inputDelayTicks; t++) {
      if (!this.localTurns.has(t)) this.localTurns.set(t, []);
    }
    for (const rid of this.remotePlayerIds) {
      let bucket = this.remoteTurns.get(rid);
      if (!bucket) {
        bucket = new Map();
        this.remoteTurns.set(rid, bucket);
      }
      for (const t of Array.from(bucket.keys())) {
        if (t < tick) bucket.delete(t);
      }
      for (let t = tick; t <= tick + this.inputDelayTicks; t++) {
        if (!bucket.has(t)) bucket.set(t, []);
      }
    }
    this.localChecksums.clear();
    this.remoteChecksums.clear();
  }

  /** Queue a local command to be broadcast for `currentTick + inputDelayTicks`. */
  queueLocalCommand(cmd: ReplayCommand): void {
    this.pendingLocal.push(cmd);
  }

  /** Seal local commands for `currentTick + inputDelayTicks` and return outgoing NetMessage. */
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

  /** Record an incoming turn bundle from any remote peer. */
  receiveRemoteTurn(
    tick: number,
    commands: ReplayCommand[],
    checksum?: string,
    fromPlayerId?: PlayerSlotId,
  ): void {
    const pid = fromPlayerId ?? this.remotePlayerId;
    if (pid === this.localPlayerId) return;
    let bucket = this.remoteTurns.get(pid);
    if (!bucket) {
      bucket = new Map();
      this.remoteTurns.set(pid, bucket);
      if (!this.remotePlayerIds.includes(pid)) {
        this.remotePlayerIds.push(pid);
      }
    }
    bucket.set(tick, commands);
    if (checksum) {
      const checkTick = Math.max(0, tick - this.inputDelayTicks);
      this.remoteChecksums.set(checkTick, checksum);
      this.checkForDesync(checkTick);
    }
  }

  /** True once local and ALL connected remote peers have submitted turn bundles for `tick`. */
  canAdvanceTick(tick: number): boolean {
    if (tick < this.inputDelayTicks) return true;
    if (!this.localTurns.has(tick)) return false;
    for (const rid of this.remotePlayerIds) {
      if (!this.remoteTurns.get(rid)?.has(tick)) return false;
    }
    return true;
  }

  /** Drain deterministically ordered (player 1 → 2 → 3 → 4) commands for `tick`. */
  drainCommandsForTick(tick: number): ScheduledCommand[] {
    const all: ScheduledCommand[] = (this.localTurns.get(tick) ?? []).map((c) => ({
      ...c,
      playerId: this.localPlayerId,
    }));
    this.localTurns.delete(tick);

    for (const rid of this.remotePlayerIds) {
      const bucket = this.remoteTurns.get(rid);
      const rcmds = (bucket?.get(tick) ?? []).map((c) => ({ ...c, playerId: rid }));
      bucket?.delete(tick);
      all.push(...rcmds);
    }

    return all.sort((a, b) => a.playerId - b.playerId);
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
  onRoomState?: (room: RoomStatePayload, playerId: PlayerSlotId) => void;
  onMatchStart?: (room: RoomStatePayload, playerId: PlayerSlotId) => void;
  onReturnToLobby?: (room: RoomStatePayload) => void;
  onPeerDisconnected?: (playerId: PlayerSlotId) => void;
  onRemoteTurn?: (tick: number, playerId: PlayerSlotId, commands: ReplayCommand[], checksum?: string) => void;
  onMapPing?: (from: PlayerSlotId, x: number, y: number, intent?: PingIntent, label?: string) => void;
  onSyncRequest?: (from: PlayerSlotId) => void;
  onSyncSnapshot?: (snapshotJson: string) => void;
  onChat?: (from: PlayerSlotId, text: string) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

/** Resolve default WebSocket relay URL for both local dev and single-origin Caddy `/ws` deploys. */
export function resolveDefaultRelayUrl(loc?: { protocol: string; hostname: string; host: string; port?: string }): string {
  const l = loc ?? (typeof window !== 'undefined' ? window.location : null);
  if (!l) return 'ws://localhost:8767';
  if (l.hostname === 'localhost' || l.hostname === '127.0.0.1') {
    return `ws://${l.hostname}:8767`;
  }
  const proto = l.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${l.host}/ws`;
}

/** Lightweight WebSocket client for S4WN's 2–4P couch room relay server. */
export class MultiplayerClient {
  private ws: MinimalSocket | null = null;
  public playerId: PlayerSlotId = 1;
  public room: RoomStatePayload | null = null;

  constructor(
    private handlers: MultiplayerClientHandlers = {},
    private socketFactory: (url: string) => MinimalSocket = (url) => new WebSocket(url) as unknown as MinimalSocket,
  ) {}

  setHandlers(handlers: MultiplayerClientHandlers): void {
    this.handlers = handlers;
  }

  isConnected(): boolean {
    return Boolean(this.ws && this.ws.readyState === 1);
  }

  connect(url: string): Promise<void> {
    if (this.ws && this.ws.readyState === 1) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      try {
        const ws = this.socketFactory(url);
        this.ws = ws;
        ws.onopen = () => resolve();
        ws.onerror = () => {
          const msg = `Cannot connect to couch relay (${url})`;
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
      case 'return_to_lobby':
        if (msg.room) this.room = msg.room;
        if (this.room) this.handlers.onReturnToLobby?.(this.room);
        break;
      case 'peer_disconnected':
        this.handlers.onPeerDisconnected?.(msg.playerId);
        break;
      case 'turn_commands':
        this.handlers.onRemoteTurn?.(msg.tick, msg.playerId, msg.commands, msg.checksum);
        break;
      case 'ping_map':
        this.handlers.onMapPing?.(msg.from, msg.x, msg.y, msg.intent, msg.label);
        break;
      case 'sync_request':
        this.handlers.onSyncRequest?.(msg.from);
        break;
      case 'sync_snapshot':
        this.handlers.onSyncSnapshot?.(msg.snapshotJson);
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

  createRoom(
    nation: string,
    mode: MultiplayerMode,
    mapSize: number,
    theme: string,
    seats?: RoomSeatInfo[],
  ): boolean {
    return this.send({ type: 'create_room', nation, mode, mapSize, theme, seats });
  }

  joinRoom(roomCode: string, nation: string, reconnectPlayerId?: PlayerSlotId): boolean {
    return this.send({
      type: 'join_room',
      roomCode: roomCode.trim().toUpperCase(),
      nation,
      reconnectPlayerId,
    });
  }

  updateSeats(seats: RoomSeatInfo[]): boolean {
    return this.send({ type: 'update_seats', seats });
  }

  updateMySeat(patch: { nation?: 'romans' | 'vikings' | 'mayans'; ready?: boolean }): boolean {
    return this.send({ type: 'update_my_seat', ...patch });
  }

  startMatch(): boolean {
    if (!this.room) return false;
    return this.send({ type: 'start_match', room: { ...this.room, started: true } });
  }

  requestRematch(): boolean {
    return this.send({ type: 'rematch' });
  }

  returnToLobby(): boolean {
    return this.send({ type: 'return_to_lobby' });
  }

  sendMapPing(x: number, y: number, label?: string, intent: PingIntent = 'look'): boolean {
    return this.send({ type: 'ping_map', from: this.playerId, x, y, intent, label });
  }

  requestResync(): boolean {
    return this.send({ type: 'sync_request', from: this.playerId });
  }

  sendSyncSnapshot(to: PlayerSlotId, snapshotJson: string): boolean {
    return this.send({ type: 'sync_snapshot', to, snapshotJson });
  }

  sendChat(text: string): boolean {
    return this.send({ type: 'chat', from: this.playerId, text });
  }

  disconnect(): void {
    this.ws?.close();
    this.ws = null;
  }
}
