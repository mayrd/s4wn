/**
 * S4WN v2 — Deterministic Replay & Command Log Serialization (Priority 7)
 *
 * Records timestamped player commands keyed by simulation tick number so
 * matches can be exported as compact JSON replays or streamed over WebSockets.
 */

export type ReplayCommandType =
  | 'place_building'
  | 'recruit_unit'
  | 'cast_spell'
  | 'build_road'
  | 'geologist_survey'
  | 'relocate_work_area'
  | 'set_distribution'
  | 'garrison_add'
  | 'garrison_release'
  | 'demolish';

export interface ReplayCommand {
  tick: number;
  type: ReplayCommandType;
  payload: Record<string, number | string>;
}

export interface ReplayMeta {
  version: number;
  nation: string;
  mapSize: number;
  theme: string;
  createdAt: string;
}

export interface SerializedReplay {
  meta: ReplayMeta;
  commands: ReplayCommand[];
}

export class ReplayLog {
  public readonly meta: ReplayMeta;
  private commands: ReplayCommand[] = [];
  private cursor = 0;

  constructor(nation: string, mapSize: number, theme: string) {
    this.meta = {
      version: 1,
      nation,
      mapSize,
      theme,
      createdAt: new Date().toISOString(),
    };
  }

  record(tick: number, type: ReplayCommandType, payload: Record<string, number | string> = {}): void {
    this.commands.push({ tick, type, payload });
  }

  getCommands(): readonly ReplayCommand[] {
    return this.commands;
  }

  /** Pop all recorded commands scheduled for `tick` (used during deterministic replay playback). */
  popCommandsForTick(tick: number): ReplayCommand[] {
    const due: ReplayCommand[] = [];
    while (this.cursor < this.commands.length && this.commands[this.cursor].tick <= tick) {
      due.push(this.commands[this.cursor]);
      this.cursor++;
    }
    return due;
  }

  resetPlayback(): void {
    this.cursor = 0;
  }

  toJson(): string {
    const data: SerializedReplay = {
      meta: this.meta,
      commands: this.commands,
    };
    return JSON.stringify(data, null, 2);
  }

  static fromJson(json: string): ReplayLog {
    const parsed = JSON.parse(json) as SerializedReplay;
    if (!parsed?.meta || !Array.isArray(parsed.commands)) {
      throw new Error('Invalid S4WN replay format');
    }
    const log = new ReplayLog(parsed.meta.nation, parsed.meta.mapSize, parsed.meta.theme);
    log.meta.createdAt = parsed.meta.createdAt;
    for (const cmd of parsed.commands) {
      log.record(cmd.tick, cmd.type, cmd.payload);
    }
    return log;
  }
}
