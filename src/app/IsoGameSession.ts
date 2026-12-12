/**
 * S4WN v3 — IsoGameSession (Lean Composition Root)
 *
 * Replaces the legacy 112 KB Babylon GameController with a crisp, modular
 * session coordinator connecting:
 * - Pure Simulation Core (GameLoop, WildlifeSim, CouchMatchSetup, SaveManager)
 * - PixiJS 8 Isometric Renderer (IsoWorldRenderer, IsoCamera, IsoInputController)
 * - Audio (SoundManager with mobile first-tap unlock)
 * - 2–4P Couch Multiplayer (LockstepCoordinator + MultiplayerClient + Reconnect Sync)
 */

import { GameLoop } from '../game/GameLoop';
import { WildlifeSim } from '../game/WildlifeSim';
import {
  CouchMatchConfig,
  CouchNation,
  SeatPlayerId,
  createCouchMatch,
  evaluateCouchMatchOutcome,
} from '../game/CouchMatchSetup';
import { BuildingType, ResourceType, garrisonCapacity } from '../economy/types';
import { Terrain, UnitKind, UnitState } from '../game/types';
import { DecorationTier } from '../game/Decorations';
import { traceRoadLine } from '../game/RoadNetwork';
import { evaluateBuildingStatus } from '../game/BuildCapabilities';
import { SoundManager } from '../audio/SoundManager';
import { SaveManager } from '../core/SaveManager';
import {
  LockstepCoordinator,
  MultiplayerClient,
  PingIntent,
  PlayerSlotId,
  ReplayCommand,
  RoomStatePayload,
  computeStateChecksum,
} from '../core/MultiplayerNetcode';
import {
  PING_INTENT_META,
  buildMatchStandings,
  executeAllyResourceGift,
} from '../game/CouchCoopActions';
import { IsoCamera } from '../iso/IsoCamera';
import { IsoInputController } from '../iso/IsoInputController';
import {
  ActiveMapPing,
  ArrowFx,
  GroundMarkerFx,
  IsoWorldRenderer,
} from '../iso/IsoWorldRenderer';
import { GameStore, SelectedBuildingSnapshot, SelectedUnitsSnapshot } from './GameStore';

export interface ActiveMpContext {
  client: MultiplayerClient;
  room: RoomStatePayload;
  playerId: PlayerSlotId;
}

export class IsoGameSession {
  public readonly loop: GameLoop;
  public readonly wildlife: WildlifeSim;
  public readonly camera = new IsoCamera();
  public readonly renderer = new IsoWorldRenderer();
  public readonly sound = new SoundManager();

  private input: IsoInputController | null = null;
  private rafId: number | null = null;
  private lastFrameMs = 0;
  private uiSyncTimer = 0;
  private disposed = false;

  // Interactive placement / selection state
  private selectedBuildingIndex: number | null = null;
  private selectedUnitIds = new Set<number>();
  private previewTile: { x: number; y: number } | null = null;
  private hoverTile: { x: number; y: number } | null = null;
  private roadStartTile: { x: number; y: number } | null = null;
  private roadPreviewTiles: Array<{ x: number; y: number }> = [];

  // Visual FX queues
  private pings: ActiveMapPing[] = [];
  private groundMarkers: GroundMarkerFx[] = [];
  private arrows: ArrowFx[] = [];

  // Optional 2–4P couch lockstep context
  private mp: ActiveMpContext | null = null;
  private lockstep: LockstepCoordinator | null = null;
  private lastFlushedTick = -1;

  // Seat roster (for team standings, ally gifting & couch HUD)
  private seatIds: number[] = [];
  private humanIds: number[] = [];
  private latestPingKey = 0;

  constructor(
    private canvas: HTMLCanvasElement,
    private store: GameStore,
    config: CouchMatchConfig,
    loadSaved = false,
    mpContext?: ActiveMpContext,
  ) {
    this.loop = createCouchMatch(config);
    this.seatIds = config.seats.map((s) => s.playerId);
    this.humanIds = config.seats.filter((s) => s.kind === 'human').map((s) => s.playerId);
    if (loadSaved) {
      this.loop.load(0);
      this.loop.state.isPaused = false;
    }
    this.wildlife = new WildlifeSim(this.loop.map);

    if (mpContext) {
      this.mp = mpContext;
      const humanIds = mpContext.room.peers.map((p) => p.playerId);
      this.humanIds = humanIds;
      this.lockstep = new LockstepCoordinator(mpContext.playerId, 2, humanIds);
      this.loop.localPlayerId = mpContext.playerId;
      this.loop.territoryManager.currentNationId = mpContext.playerId;
    }

    this.sound.generateDefaults();
    this.sound.setSfxVolume(store.state.sfxVolume);
    this.sound.setAmbienceVolume(store.state.ambienceVolume);
    this.sound.setMusicVolume(store.state.musicVolume);
  }

  async start(): Promise<void> {
    await this.renderer.init(this.canvas);
    if (this.disposed) return;

    this.camera.setViewport(this.renderer.app.screen.width, this.renderer.app.screen.height);
    this.focusCastle(true);

    this.input = new IsoInputController(this.canvas, this.camera, {
      getElevation: (tx, ty) => this.loop.map.get(Math.round(tx), Math.round(ty))?.elevation ?? 0,
      isRoadDragActive: () => this.store.state.pavingRoadMode,
      onTapTile: (tx, ty) => this.handleTapTile(tx, ty),
      onHoverTile: (tx, ty) => this.handleHoverTile(tx, ty),
      onRoadDragStart: (tx, ty) => {
        this.roadStartTile = { x: tx, y: ty };
        this.roadPreviewTiles = [{ x: tx, y: ty }];
        this.store.update({ pendingRoadCount: 1 });
      },
      onRoadDragMove: (tx, ty) => {
        if (!this.roadStartTile) return;
        this.roadPreviewTiles = traceRoadLine(this.roadStartTile.x, this.roadStartTile.y, tx, ty);
        this.store.update({ pendingRoadCount: this.roadPreviewTiles.length });
      },
      onRoadDragEnd: (tx, ty) => {
        if (!this.roadStartTile) return;
        this.roadPreviewTiles = traceRoadLine(this.roadStartTile.x, this.roadStartTile.y, tx, ty);
        this.store.update({ pendingRoadCount: this.roadPreviewTiles.length });
      },
      onFirstInteraction: () => {
        this.sound.unlock();
      },
    });

    this.syncStore();
    this.lastFrameMs = performance.now();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private frame = (nowMs: number): void => {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    // Advance simulation (lockstep-gated in multiplayer, direct in solo)
    if (this.lockstep && this.mp) {
      const curTick = this.loop.state.ticks;
      if (curTick > this.lastFlushedTick) {
        this.lastFlushedTick = curTick;
        const hash = curTick % 20 === 0 ? this.computeChecksum() : undefined;
        const out = this.lockstep.flushLocalTurn(curTick, hash);
        this.mp.client.send(out);
      }
      if (this.lockstep.canAdvanceTick(curTick)) {
        const scheduled = this.lockstep.drainCommandsForTick(curTick);
        for (const cmd of scheduled) {
          this.applyCommand(cmd.playerId, cmd);
        }
        this.loop.update(dt);
      }
    } else {
      this.loop.update(dt);
    }

    if (!this.loop.state.isPaused) {
      this.wildlife.update(dt);
      this.sound.updateAmbience(dt);
    }

    // Drain defensive projectiles & combat visual bursts
    const ais = this.loop.aiControllers.length > 0 ? this.loop.aiControllers : [this.loop.enemyAI];
    for (const ai of ais) {
      for (const proj of ai.recentProjectiles) {
        this.arrows.push({
          fromX: proj.fromX,
          fromY: proj.fromY,
          toX: proj.toX,
          toY: proj.toY,
          age: 0,
          duration: 0.45,
        });
      }
    }
    for (const ev of this.loop.drainCombatVisualEvents()) {
      this.groundMarkers.push({
        x: ev.x,
        y: ev.y,
        color: ev.type === 'heal' ? 0x52e07a : ev.type === 'tower_capture' ? 0xf4c44e : 0xff5a5a,
        age: 0,
        kind: ev.type === 'heal' ? 'heal' : 'spark',
      });
      if (ev.type === 'raid_warning') {
        this.sound.play('alert', 0.65);
      }
    }

    // Age FX arrays
    this.pings = this.pings.filter((p) => {
      p.age += dt;
      return p.age < 5.0;
    });
    this.groundMarkers = this.groundMarkers.filter((g) => {
      g.age += dt;
      return g.age < 0.7;
    });
    this.arrows = this.arrows.filter((a) => {
      a.age += dt;
      return a.age < a.duration;
    });

    this.renderer.render(dt, this.loop, this.wildlife, this.camera, {
      placingBuilding: this.store.state.placingBuilding,
      placingDecoration: this.store.state.placingDecoration,
      pavingRoadMode: this.store.state.pavingRoadMode,
      previewTile: this.previewTile ?? this.hoverTile,
      roadPreviewTiles: this.roadPreviewTiles,
      selectedBuildingIndex: this.selectedBuildingIndex,
      selectedUnitIds: this.selectedUnitIds,
      settingWorkArea: this.store.state.settingWorkArea,
      pings: this.pings,
      groundMarkers: this.groundMarkers,
      arrows: this.arrows,
    });

    this.uiSyncTimer += dt;
    if (this.uiSyncTimer >= 0.2) {
      this.uiSyncTimer = 0;
      this.syncStore();
    }

    this.rafId = requestAnimationFrame(this.frame);
  };

  // ── Multiplayer Incoming Hooks ─────────────────────────────────────

  receiveRemoteTurn(tick: number, playerId: PlayerSlotId, commands: ReplayCommand[], checksum?: string): void {
    this.lockstep?.receiveRemoteTurn(tick, commands, checksum, playerId);
  }

  receiveMapPing(from: PlayerSlotId, x: number, y: number, label?: string, intent: PingIntent = 'look'): void {
    const meta = PING_INTENT_META[intent] ?? PING_INTENT_META.look;
    const text = label || meta.label;
    this.pings.push({ x, y, ownerId: from, label: text, intent, age: 0 });
    this.sound.play(intent === 'attack' ? 'alert' : 'click', 0.55);
    this.latestPingKey++;
    this.store.update({
      latestPing: { id: this.latestPingKey, from, x, y, intent, label: text, expiresAt: Date.now() + 8000 },
    });
    this.store.showToast(`${meta.icon} P${from}: ${text}`);
  }

  /** A remote couch player dropped mid-match: unblock lockstep so the table keeps playing. */
  handlePeerDisconnected(playerId: PlayerSlotId): void {
    this.lockstep?.removeRemotePeer(playerId);
    this.store.showToast(`P${playerId} disconnected — game continues. They can rejoin with the room code.`);
  }

  /** A reconnecting couch player is back: wait for their turns again. */
  handlePeerReconnected(playerId: PlayerSlotId): void {
    if (playerId === this.mp?.playerId) return;
    this.lockstep?.addRemotePeer(playerId);
  }

  exportSnapshotJson(): string {
    return JSON.stringify({
      version: 3,
      timestamp: Date.now(),
      gameState: this.loop.state,
      map: this.loop.map.toJSON(),
      economy: this.loop.economy.toJSON(),
      units: {
        nextUnitId: this.loop.unitManager.nextUnitId,
        units: this.loop.unitManager.units.map((u) => ({
          id: u.id, kind: u.kind, x: u.x, y: u.y, hp: u.hp, ownerId: u.ownerId,
          state: u.state, stance: u.stance, attackTargetId: u.attackTargetId,
          assignedBuilding: u.assignedBuilding, rank: u.rank, experience: u.experience,
          dyingTimer: u.dyingTimer, garrisonBuildingIndex: u.garrisonBuildingIndex,
          carrying: u.carrying, isExpandingBorder: u.isExpandingBorder,
        })),
      },
      roads: this.loop.roadNetwork.serialize(),
      geologist: this.loop.geologist.serialize(),
      decorations: this.loop.decorations.serialize(),
      diplomacy: this.loop.diplomacy.serialize(),
    });
  }

  applySnapshotJson(raw: string): void {
    try {
      const data = JSON.parse(raw);
      this.loop.applySaveData(data);
      this.loop.state.isPaused = false;
      // Re-align lockstep turn flushing with the host's tick so we don't re-send stale turns.
      this.lastFlushedTick = this.loop.state.ticks - 1;
      this.lockstep?.resyncFromTick(this.loop.state.ticks);
      this.store.showToast('Reconnected & synced with host!');
      this.syncStore();
    } catch {
      // ignore invalid snapshot
    }
  }

  private computeChecksum(): string {
    // Fold every seat's stockpile into the hash so gifts / per-player economies stay in sync.
    const resources: number[] = [];
    const pids = this.seatIds.length > 0 ? this.seatIds : [1, 2, 3, 4];
    for (const pid of pids) resources.push(...this.loop.economy.getResourceCounts(pid));
    return computeStateChecksum({
      ticks: this.loop.state.ticks,
      resources,
      buildings: this.loop.economy.buildings,
      units: this.loop.unitManager.units,
    });
  }

  // ── Command Dispatch (Solo & 2–4P Lockstep Unified) ───────────────

  private dispatchCommand(cmd: Omit<ReplayCommand, 'tick'>): void {
    const full: ReplayCommand = { ...cmd, tick: this.loop.state.ticks };
    if (this.lockstep) {
      this.lockstep.queueLocalCommand(full);
    } else {
      this.applyCommand(this.loop.localPlayerId as PlayerSlotId, full);
    }
  }

  private applyCommand(ownerId: SeatPlayerId, cmd: ReplayCommand): void {
    const p = cmd.payload;
    switch (cmd.type) {
      case 'place_building': {
        const kind = p.kind as BuildingType;
        const x = Number(p.x);
        const y = Number(p.y);
        const created = this.loop.economy.tryPlaceBuilding(kind, x, y, this.loop.map, ownerId);
        if (created) {
          this.loop.constructionManager.registerSite(created.index, kind, x, y, ownerId, this.loop.map);
          this.groundMarkers.push({ x, y, color: 0x52e07a, age: 0, kind: 'move' });
          if (ownerId === this.loop.localPlayerId) {
            this.sound.play('build', 0.7);
            this.selectedBuildingIndex = created.index;
          }
        } else if (ownerId === this.loop.localPlayerId) {
          this.store.showToast('Cannot build here (check territory & planks/stone)');
        }
        break;
      }
      case 'place_decoration': {
        const tier = p.tier as DecorationTier;
        const x = Number(p.x);
        const y = Number(p.y);
        const nat = this.loop.seatNations[ownerId] ?? 'romans';
        const res = this.loop.decorations.placeDecoration(tier, nat, x, y, ownerId, this.loop.economy, this.loop.map);
        if (res.ok) {
          this.groundMarkers.push({ x, y, color: 0xf4c44e, age: 0, kind: 'heal' });
          if (ownerId === this.loop.localPlayerId) this.sound.play('build', 0.65);
        } else if (ownerId === this.loop.localPlayerId && res.reason) {
          this.store.showToast(res.reason);
        }
        break;
      }
      case 'pave_road': {
        const tiles = (p.tiles as Array<{ x: number; y: number }>) ?? [];
        let paved = 0;
        for (const t of tiles) {
          if (this.loop.roadNetwork.buildStoneRoad(t.x, t.y, this.loop.map, ownerId)) paved++;
        }
        if (paved > 0 && ownerId === this.loop.localPlayerId) {
          this.sound.play('build', 0.55);
          this.store.showToast(`Paved ${paved} cobblestone tiles (+25% speed)`);
        }
        break;
      }
      case 'move_units':
      case 'attack_move': {
        const ids = (p.ids as number[]) ?? [];
        const tx = Number(p.x);
        const ty = Number(p.y);
        const isAttack = cmd.type === 'attack_move';
        for (let i = 0; i < ids.length; i++) {
          const u = this.loop.unitManager.getUnit(ids[i]);
          if (!u || u.ownerId !== ownerId || !u.isAlive()) continue;
          const ox = (i % 3) - 1;
          const oy = Math.floor(i / 3) - 1;
          const destX = Math.max(1, Math.min(this.loop.map.width - 2, tx + ox));
          const destY = Math.max(1, Math.min(this.loop.map.height - 2, ty + oy));
          this.loop.unitManager.moveUnitTo(u.id, destX, destY, this.loop.map);
          u.attackMoveTarget = isAttack ? { x: destX, y: destY } : null;
          if (u.kind === UnitKind.Pioneer) {
            u.isExpandingBorder = true;
          }
        }
        if (ownerId === this.loop.localPlayerId) {
          this.groundMarkers.push({ x: tx, y: ty, color: isAttack ? 0xff5a5a : 0xffe066, age: 0, kind: isAttack ? 'attack' : 'move' });
          this.sound.play('click', 0.45);
        }
        break;
      }
      case 'stop_units': {
        const ids = (p.ids as number[]) ?? [];
        for (const id of ids) {
          const u = this.loop.unitManager.getUnit(id);
          if (u && u.ownerId === ownerId) {
            u.path = null;
            u.attackTargetId = null;
            u.attackMoveTarget = null;
            u.state = UnitState.Idle;
          }
        }
        break;
      }
      case 'recruit_unit': {
        const role = String(p.role);
        const buildingIndex = Number(p.buildingIndex);
        this.executeRecruit(ownerId, role, buildingIndex);
        break;
      }
      case 'set_work_area': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (b && b.ownerId === ownerId) {
          b.workCenterX = Number(p.x);
          b.workCenterY = Number(p.y);
          if (ownerId === this.loop.localPlayerId) {
            this.store.showToast('Work area flag moved');
            this.sound.play('click', 0.5);
          }
        }
        break;
      }
      case 'toggle_pause_building': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (b && b.ownerId === ownerId) {
          b.isActive = !b.isActive;
        }
        break;
      }
      case 'gift_resource': {
        const to = Number(p.to);
        const resource = Number(p.resource) as ResourceType;
        const amount = Number(p.amount);
        const res = executeAllyResourceGift(this.loop.economy, this.loop.diplomacy, ownerId, to, resource, amount);
        const localId = this.loop.localPlayerId;
        if (res.ok) {
          const castle = this.loop.economy.buildings.find(
            (b) => b.ownerId === to && b.kind === BuildingType.Castle && b.hp > 0,
          );
          if (castle) this.groundMarkers.push({ x: castle.x, y: castle.y, color: 0xf4c44e, age: 0, kind: 'heal' });
          const name = ResourceType[resource] ?? 'supplies';
          if (ownerId === localId) {
            this.sound.play('build', 0.5);
            this.store.showToast(`🤝 Sent ${res.transferred} ${name} to P${to}`);
          } else if (to === localId) {
            this.sound.play('click', 0.7);
            this.store.showToast(`🎁 P${ownerId} gifted you ${res.transferred} ${name}!`);
          }
        } else if (ownerId === localId && res.reason) {
          this.store.showToast(res.reason);
        }
        break;
      }
      case 'demolish_building': {
        const res = this.loop.economy.demolishBuilding(Number(p.buildingIndex));
        if (res.ok && ownerId === this.loop.localPlayerId) {
          this.selectedBuildingIndex = null;
          this.sound.play('build', 0.6);
          this.store.showToast('Building demolished (50% materials refunded)');
        } else if (!res.ok && ownerId === this.loop.localPlayerId && res.reason) {
          this.store.showToast(res.reason);
        }
        break;
      }
      case 'garrison_tower': {
        const b = this.loop.economy.getBuilding(Number(p.buildingIndex));
        if (!b || b.ownerId !== ownerId) break;
        const cap = garrisonCapacity(b.kind);
        if ((b.garrisonUnitIds?.length ?? 0) >= cap) break;
        const soldier = this.loop.unitManager
          .getAliveUnits()
          .find((u) => u.ownerId === ownerId && u.canFight() && !u.isGarrisoned());
        if (soldier) {
          soldier.garrisonBuildingIndex = b.index;
          b.garrisonUnitIds = [...(b.garrisonUnitIds ?? []), soldier.id];
          if (ownerId === this.loop.localPlayerId) this.store.showToast('Soldier garrisoned in tower');
        } else if (ownerId === this.loop.localPlayerId) {
          this.store.showToast('No free soldier available to garrison');
        }
        break;
      }
    }
    this.syncStore();
  }

  private executeRecruit(ownerId: SeatPlayerId, role: string, buildingIndex: number): void {
    const spawnBuilding =
      this.loop.economy.getBuilding(buildingIndex) ??
      this.loop.economy.buildings.find((b) => b.ownerId === ownerId && b.kind === BuildingType.Barracks && b.constructionProgress >= 1.0) ??
      this.loop.economy.buildings.find((b) => b.ownerId === ownerId && b.kind === BuildingType.Castle && b.hp > 0);
    if (!spawnBuilding) return;

    const freeSettler = this.loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === ownerId && u.kind === UnitKind.Settler && u.assignedBuilding === null && !u.carrying);

    const isMilitary = role === 'swordsman' || role === 'archer';
    if (isMilitary) {
      if (this.loop.economy.getResource(ResourceType.Weapons, ownerId) < 1) {
        if (ownerId === this.loop.localPlayerId) this.store.showToast('Need 1 Weapon to train soldier');
        return;
      }
      if (!freeSettler) {
        if (ownerId === this.loop.localPlayerId) this.store.showToast('Need a free Settler (build Residences)');
        return;
      }
      this.loop.economy.removeResource(ResourceType.Weapons, 1, ownerId);
      freeSettler.kind = role === 'archer' ? UnitKind.Bowman : UnitKind.Swordsman;
      freeSettler.x = spawnBuilding.x + 1;
      freeSettler.y = spawnBuilding.y + 1;
      freeSettler.hp = freeSettler.getMaxHp();
      if (ownerId === this.loop.localPlayerId) {
        this.sound.play('click', 0.6);
        this.store.showToast(role === 'archer' ? 'Archer recruited!' : 'Swordsman recruited!');
      }
      return;
    }

    // Specialist conversion (Pioneer or Geologist)
    if (!freeSettler) {
      if (ownerId === this.loop.localPlayerId) this.store.showToast('Need a free Settler');
      return;
    }
    if (role === 'geologist' && this.loop.economy.getResource(ResourceType.Tools, ownerId) >= 1) {
      this.loop.economy.removeResource(ResourceType.Tools, 1, ownerId);
    }
    freeSettler.kind = role === 'geologist' ? UnitKind.Geologist : UnitKind.Pioneer;
    if (role === 'pioneer') freeSettler.isExpandingBorder = true;
    if (ownerId === this.loop.localPlayerId) {
      this.sound.play('click', 0.6);
      this.store.showToast(role === 'geologist' ? 'Geologist ready — tap a mountain!' : 'Pioneer ready — expanding border!');
    }
  }

  // ── Touch Tap & Mode Handlers ──────────────────────────────────────

  private handleHoverTile(tx: number, ty: number): void {
    if (this.store.state.placingBuilding !== null || this.store.state.placingDecoration !== null) {
      this.hoverTile = { x: tx, y: ty };
    }
  }

  private handleTapTile(tx: number, ty: number): void {
    const st = this.store.state;
    const localId = this.loop.localPlayerId;

    // 1. Ally Map Ping Mode
    if (st.pingMode) {
      const intent = st.pingIntent ?? 'look';
      const label = PING_INTENT_META[intent].label;
      this.pings.push({ x: tx, y: ty, ownerId: localId, label, intent, age: 0 });
      this.mp?.client.sendMapPing(tx, ty, label, intent);
      this.store.update({ pingMode: false });
      this.sound.play('click', 0.6);
      return;
    }

    // 2. Relocate Work-Area Flag
    if (st.settingWorkArea && this.selectedBuildingIndex !== null) {
      this.dispatchCommand({
        type: 'set_work_area',
        payload: { buildingIndex: this.selectedBuildingIndex, x: tx, y: ty },
      });
      this.store.update({ settingWorkArea: false });
      return;
    }

    // 3. Building or Decoration Placement (tap to position preview; tap same tile or Confirm button to build!)
    if (st.placingBuilding !== null || st.placingDecoration !== null) {
      const tile = this.loop.map.get(tx, ty);
      const valid = Boolean(
        tile &&
          tile.territory === localId &&
          this.loop.map.isBuildable(tx, ty) &&
          !this.loop.map.isBlockedByBuilding(tx, ty),
      );
      if (this.previewTile && this.previewTile.x === tx && this.previewTile.y === ty && valid) {
        this.confirmPlacement();
      } else {
        this.previewTile = { x: tx, y: ty };
        this.store.update({ pendingPlacementTile: { x: tx, y: ty, valid } });
      }
      return;
    }

    // 4. Smart Army / Specialist Tap Orders when units are selected
    if (this.selectedUnitIds.size > 0) {
      const clickedOwnBuilding = this.findBuildingNear(tx, ty, localId);
      if (clickedOwnBuilding) {
        this.selectedUnitIds.clear();
        this.selectedBuildingIndex = clickedOwnBuilding.index;
        this.syncStore();
        return;
      }

      const clickedEnemy =
        this.loop.unitManager
          .getAliveUnits()
          .some((u) => this.loop.diplomacy.isHostile(localId, u.ownerId) && Math.hypot(u.x - tx, u.y - ty) <= 2.2) ||
        this.loop.economy.buildings.some(
          (b) => b.hp > 0 && this.loop.diplomacy.isHostile(localId, b.ownerId) && Math.hypot(b.x - tx, b.y - ty) <= 2.4,
        );

      this.dispatchCommand({
        type: clickedEnemy ? 'attack_move' : 'move_units',
        payload: { ids: Array.from(this.selectedUnitIds), x: tx, y: ty },
      });
      return;
    }

    // 5. Select Building or Unit under finger
    const bld = this.findBuildingNear(tx, ty);
    if (bld) {
      this.selectedBuildingIndex = bld.index;
      this.selectedUnitIds.clear();
      this.store.update({ activeTab: 'none' });
      this.sound.play('click', 0.4);
      this.syncStore();
      return;
    }

    const tappedUnit = this.loop.unitManager
      .getAliveUnits()
      .find((u) => u.ownerId === localId && !u.isGarrisoned() && Math.hypot(u.x - tx, u.y - ty) <= 1.8);
    if (tappedUnit) {
      this.selectedBuildingIndex = null;
      this.selectedUnitIds.clear();
      this.selectedUnitIds.add(tappedUnit.id);
      this.sound.play('click', 0.4);
      this.syncStore();
      return;
    }

    // Clear selection on open ground tap
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.store.update({ activeTab: 'none' });
    this.syncStore();
  }

  private findBuildingNear(tx: number, ty: number, onlyOwner?: number) {
    let best = null;
    let bestDist = 2.1;
    for (const b of this.loop.economy.buildings) {
      if (b.hp <= 0) continue;
      if (onlyOwner !== undefined && b.ownerId !== onlyOwner) continue;
      const d = Math.hypot(b.x - tx, b.y - ty);
      if (d < bestDist) {
        bestDist = d;
        best = b;
      }
    }
    return best;
  }

  // ── Public UI Command API ──────────────────────────────────────────

  focusCastle(instant = false): void {
    const castle = this.loop.economy.buildings.find(
      (b) => b.ownerId === this.loop.localPlayerId && b.kind === BuildingType.Castle && b.hp > 0,
    );
    if (castle) {
      const elev = this.loop.map.get(castle.x, castle.y)?.elevation ?? 0;
      this.camera.focusTile(castle.x, castle.y, elev, instant);
    } else {
      this.camera.focusTile(this.loop.map.width * 0.5, this.loop.map.height * 0.5, 0, instant);
    }
  }

  focusTile(x: number, y: number): void {
    const elev = this.loop.map.get(Math.round(x), Math.round(y))?.elevation ?? 0;
    this.camera.focusTile(x, y, elev, false);
  }

  setZoom(z: number): void {
    this.camera.setZoomCentered(z);
    this.store.update({ zoom: this.camera.zoom });
  }

  startPlaceBuilding(kind: BuildingType): void {
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.previewTile = null;
    this.hoverTile = null;
    this.roadPreviewTiles = [];
    this.store.update({
      activeTab: 'none',
      placingBuilding: kind,
      placingDecoration: null,
      pavingRoadMode: false,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
      pendingRoadCount: 0,
    });
  }

  startPlaceDecoration(tier: DecorationTier): void {
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.previewTile = null;
    this.hoverTile = null;
    this.store.update({
      activeTab: 'none',
      placingBuilding: null,
      placingDecoration: tier,
      pavingRoadMode: false,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
    });
  }

  startPaveRoad(): void {
    this.selectedBuildingIndex = null;
    this.selectedUnitIds.clear();
    this.previewTile = null;
    this.hoverTile = null;
    this.roadPreviewTiles = [];
    this.store.update({
      activeTab: 'none',
      placingBuilding: null,
      placingDecoration: null,
      pavingRoadMode: true,
      settingWorkArea: false,
      pingMode: false,
      pendingRoadCount: 0,
    });
    this.store.showToast('Drag across your land to preview road, then tap Confirm');
  }

  confirmPlacement(): void {
    const st = this.store.state;
    if (st.pavingRoadMode && this.roadPreviewTiles.length > 0) {
      this.dispatchCommand({
        type: 'pave_road',
        payload: { tiles: [...this.roadPreviewTiles] },
      });
      this.roadPreviewTiles = [];
      this.roadStartTile = null;
      this.store.update({ pavingRoadMode: false, pendingRoadCount: 0 });
      return;
    }
    const targetTile = this.previewTile ?? this.hoverTile;
    if (st.placingBuilding !== null && targetTile) {
      this.dispatchCommand({
        type: 'place_building',
        payload: { kind: st.placingBuilding, x: targetTile.x, y: targetTile.y },
      });
      this.cancelModes();
      return;
    }
    if (st.placingDecoration !== null && targetTile) {
      this.dispatchCommand({
        type: 'place_decoration',
        payload: { tier: st.placingDecoration, x: targetTile.x, y: targetTile.y },
      });
      this.cancelModes();
    }
  }

  cancelModes(): void {
    this.previewTile = null;
    this.hoverTile = null;
    this.roadStartTile = null;
    this.roadPreviewTiles = [];
    this.store.update({
      placingBuilding: null,
      placingDecoration: null,
      pavingRoadMode: false,
      settingWorkArea: false,
      pingMode: false,
      pendingPlacementTile: null,
      pendingRoadCount: 0,
    });
  }

  toggleSelectedBuildingPause(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'toggle_pause_building', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  startSetWorkArea(): void {
    if (this.selectedBuildingIndex === null) return;
    this.store.update({ settingWorkArea: true });
    this.store.showToast('Tap anywhere on the map to move the work flag');
  }

  recruitUnit(role: 'swordsman' | 'archer' | 'pioneer' | 'geologist', buildingIndex?: number): void {
    this.dispatchCommand({
      type: 'recruit_unit',
      payload: { role, buildingIndex: buildingIndex ?? this.selectedBuildingIndex ?? -1 },
    });
  }

  garrisonSelectedTower(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'garrison_tower', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  demolishSelectedBuilding(): void {
    if (this.selectedBuildingIndex === null) return;
    this.dispatchCommand({ type: 'demolish_building', payload: { buildingIndex: this.selectedBuildingIndex } });
  }

  /** Send a tax-free resource bundle to an allied couch teammate (lockstep-deterministic). */
  giftResourceToAlly(toPlayerId: number, resource: ResourceType, amount: number): void {
    const localId = this.loop.localPlayerId;
    if (!this.loop.diplomacy.areAllies(localId, toPlayerId) || toPlayerId === localId) {
      this.store.showToast('Can only gift resources to allied teammates');
      return;
    }
    if (this.loop.economy.getResource(resource, localId) < amount) {
      this.store.showToast(`Not enough supplies (need ${amount})`);
      return;
    }
    this.dispatchCommand({ type: 'gift_resource', payload: { to: toPlayerId, resource, amount } });
  }

  selectUnitGroup(group: 'all_army' | 'swordsmen' | 'archers' | 'pioneers' | 'geologists'): void {
    const localId = this.loop.localPlayerId;
    const alive = this.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === localId && !u.isGarrisoned());
    const matched = alive.filter((u) => {
      if (group === 'all_army') return u.canFight();
      if (group === 'swordsmen') return u.kind === UnitKind.Swordsman || u.kind === UnitKind.SquadLeader;
      if (group === 'archers') return u.kind === UnitKind.Bowman;
      if (group === 'pioneers') return u.kind === UnitKind.Pioneer;
      return u.kind === UnitKind.Geologist;
    });
    this.selectedBuildingIndex = null;
    this.selectedUnitIds = new Set(matched.map((u) => u.id));
    if (matched.length > 0) {
      this.focusTile(matched[0].x, matched[0].y);
      this.store.update({ activeTab: 'none' });
      this.store.showToast(`Selected ${matched.length} unit(s) — tap map to command`);
    } else {
      this.store.showToast('No units of that type yet');
    }
    this.syncStore();
  }

  issueUnitAction(action: 'stop' | 'attack_move_nearest'): void {
    if (this.selectedUnitIds.size === 0) return;
    if (action === 'stop') {
      this.dispatchCommand({ type: 'stop_units', payload: { ids: Array.from(this.selectedUnitIds) } });
      return;
    }
    const enemyCastle = this.loop.economy.buildings.find(
      (b) => b.hp > 0 && this.loop.diplomacy.isHostile(this.loop.localPlayerId, b.ownerId),
    );
    if (enemyCastle) {
      this.dispatchCommand({
        type: 'attack_move',
        payload: { ids: Array.from(this.selectedUnitIds), x: enemyCastle.x, y: enemyCastle.y },
      });
    }
  }

  saveGame(slot = 0): void {
    const nat = this.loop.seatNations[this.loop.localPlayerId] ?? 'romans';
    const ok = this.loop.save(slot, nat);
    this.store.update({ hasSave: SaveManager.hasSave() });
    this.store.showToast(ok ? 'Game saved!' : 'Save failed');
  }

  getMinimapData() {
    const map = this.loop.map;
    const tiles: Array<{ terrain: Terrain; territory: number; explored: boolean; visible: boolean }> = [];
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        const t = map.get(x, y);
        tiles.push({
          terrain: t?.terrain ?? Terrain.Grass,
          territory: t?.territory ?? 0,
          explored: this.loop.state.showFullMap || map.isExplored(x, y),
          visible: this.loop.state.showFullMap || (t?.visibility ?? 0) > 0,
        });
      }
    }
    const localId = this.loop.localPlayerId;
    const buildings = this.loop.economy.buildings
      .filter((b) => b.hp > 0 && (this.loop.state.showFullMap || map.isExplored(b.x, b.y)))
      .map((b) => ({ x: b.x, y: b.y, ownerId: b.ownerId, isCastle: b.kind === BuildingType.Castle }));
    const units = this.loop.unitManager
      .getAliveUnits()
      .filter(
        (u) =>
          !u.isGarrisoned() &&
          (this.loop.diplomacy.areAllies(localId, u.ownerId) ||
            (map.get(Math.round(u.x), Math.round(u.y))?.visibility ?? 0) > 0),
      )
      .map((u) => ({ x: u.x, y: u.y, ownerId: u.ownerId }));
    const centerTile = this.camera.screenToTile(this.camera.viewportW * 0.5, this.camera.viewportH * 0.5);
    const pings = this.pings.map((p) => ({
      x: p.x,
      y: p.y,
      color: PING_INTENT_META[p.intent ?? 'look'].colorHex,
      age: p.age,
    }));
    return { width: map.width, height: map.height, tiles, buildings, units, pings, cameraTile: centerTile };
  }

  // ── Reactive Store Snapshot ────────────────────────────────────────

  syncStore(): void {
    const localId = this.loop.localPlayerId as SeatPlayerId;
    const alive = this.loop.unitManager.getAliveUnits().filter((u) => u.ownerId === localId);
    const swordsmen = alive.filter((u) => u.kind === UnitKind.Swordsman || u.kind === UnitKind.SquadLeader).length;
    const archers = alive.filter((u) => u.kind === UnitKind.Bowman).length;
    const pioneers = alive.filter((u) => u.kind === UnitKind.Pioneer).length;
    const geologists = alive.filter((u) => u.kind === UnitKind.Geologist).length;

    let selectedBuilding: SelectedBuildingSnapshot | null = null;
    if (this.selectedBuildingIndex !== null) {
      const b = this.loop.economy.getBuilding(this.selectedBuildingIndex);
      if (b && b.hp > 0) {
        const status = evaluateBuildingStatus(b, this.loop.economy.getResource(ResourceType.Tools, localId));
        const vein = this.loop.geologist.getNearestVeinForMine(b.kind, b.x, b.y);
        selectedBuilding = {
          index: b.index,
          kind: b.kind,
          ownerId: b.ownerId,
          x: b.x,
          y: b.y,
          hp: Math.round(b.hp),
          maxHp: Math.round(b.maxHp),
          constructionProgress: b.constructionProgress,
          isActive: b.isActive,
          isPaused: !b.isActive,
          settlers: b.assignedSettlers.length,
          maxSettlers: b.maxSettlers,
          garrisonCount: b.garrisonUnitIds?.length ?? 0,
          garrisonCap: garrisonCapacity(b.kind),
          workArea:
            b.workCenterX !== undefined && b.workCenterY !== undefined
              ? { x: b.workCenterX, y: b.workCenterY }
              : null,
          statusLabel: status.replace(/_/g, ' '),
          veinRemaining: vein ? vein.remaining : null,
          veinMax: vein ? vein.maxAmount : null,
        };
      } else {
        this.selectedBuildingIndex = null;
      }
    }

    let selectedUnits: SelectedUnitsSnapshot | null = null;
    if (this.selectedUnitIds.size > 0) {
      const sel = alive.filter((u) => this.selectedUnitIds.has(u.id));
      if (sel.length > 0) {
        selectedUnits = {
          count: sel.length,
          ids: sel.map((u) => u.id),
          swordsmen: sel.filter((u) => u.kind === UnitKind.Swordsman || u.kind === UnitKind.SquadLeader).length,
          archers: sel.filter((u) => u.kind === UnitKind.Bowman).length,
          pioneers: sel.filter((u) => u.kind === UnitKind.Pioneer).length,
          geologists: sel.filter((u) => u.kind === UnitKind.Geologist).length,
          civilians: sel.filter((u) => !u.canFight() && u.kind !== UnitKind.Pioneer && u.kind !== UnitKind.Geologist).length,
        };
      } else {
        this.selectedUnitIds.clear();
      }
    }

    const outcome = evaluateCouchMatchOutcome(this.loop, localId);
    const nation: CouchNation = this.loop.seatNations[localId] ?? 'romans';

    this.store.update({
      localPlayerId: localId,
      nation,
      isPaused: this.loop.state.isPaused,
      gameSpeed: this.loop.state.gameSpeed,
      gameTime: this.loop.state.gameTime,
      zoom: this.camera.zoom,
      outcome,
      resources: this.loop.economy.getResourceCounts(localId),
      selectedBuilding,
      selectedUnits,
      army: {
        totalSoldiers: swordsmen + archers,
        swordsmen,
        archers,
        pioneers,
        geologists,
        freeSettlers: this.loop.getFreeSettlerCount(localId),
        housingUsed: alive.length,
        housingCap: this.loop.getHousingCap(localId),
        combatStrength: Math.round(100 + this.loop.economy.combatStrength),
      },
      alerts: this.loop.alertInbox.getAlerts().slice(0, 6),
      matchStats: outcome !== 'playing' ? this.loop.matchStats.serialize() : null,
      allyIds: this.seatIds.filter((pid) => pid !== localId && this.loop.diplomacy.areAllies(localId, pid)),
      matchStandings:
        outcome !== 'playing'
          ? buildMatchStandings(this.loop, this.seatIds, this.humanIds, outcome)
          : null,
    });
  }

  dispose(): void {
    this.disposed = true;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.input?.dispose();
    this.renderer.dispose();
    this.sound.dispose();
  }
}
