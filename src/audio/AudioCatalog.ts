/**
 * Pure Audio Catalog & Musical Scheduling Helpers (zero DOM/WebAudio imports).
 *
 * Maps high-level game SFX/Foley/Music/Ambience IDs to pre-rendered Vorbis OGG
 * buffer keys, cycles round-robin variants cleanly without adjacent repetition,
 * selects faction-appropriate playlists, and provides hysteresis-smoothed combat
 * tension switching so the soundtrack never whipsaws between peace and battle.
 */

import type { FoleySoundId } from './FoleySynth';

export type UIAudioEvent =
  | 'click'
  | 'select'
  | 'build'
  | 'complete'
  | 'error'
  | 'destroy'
  | 'alert'
  | 'ping'
  | 'recruit'
  | 'victory'
  | 'defeat';

export type MusicTrackId =
  | 'music_romans_pastoral'
  | 'music_vikings_nordic'
  | 'music_mayans_jungle'
  | 'music_menu_theme'
  | 'music_skirmish_tension';

export type AmbienceLoopId =
  | 'amb_meadow'
  | 'amb_forest'
  | 'amb_water'
  | 'amb_mountain';

export type BirdCallId =
  | 'amb_bird_0'
  | 'amb_bird_1'
  | 'amb_bird_2'
  | 'amb_bird_3';

export const UI_AUDIO_VARIANTS: Readonly<Record<UIAudioEvent, readonly string[]>> = {
  click: ['ui_click_0', 'ui_click_1'],
  select: ['ui_select'],
  build: ['ui_build_0', 'ui_build_1'],
  complete: ['ui_complete'],
  error: ['ui_error'],
  destroy: ['ui_destroy'],
  alert: ['ui_alert'],
  ping: ['ui_ping'],
  recruit: ['ui_recruit'],
  victory: ['ui_victory'],
  defeat: ['ui_defeat'],
};

export const FOLEY_AUDIO_VARIANTS: Readonly<Record<FoleySoundId, readonly string[]>> = {
  axe_chop: ['axe_chop_0', 'axe_chop_1', 'axe_chop_2'],
  tree_fall: ['tree_fall'],
  sapling_plant: ['sapling_plant'],
  hammer_build: ['hammer_build_0', 'hammer_build_1', 'hammer_build_2'],
  pickaxe_clink: ['pickaxe_clink_0', 'pickaxe_clink_1', 'pickaxe_clink_2'],
  anvil_clang: ['anvil_clang_0', 'anvil_clang_1'],
  saw_stroke: ['saw_stroke'],
  scythe_swish: ['scythe_swish'],
  water_splash: ['water_splash'],
  mill_turn: ['mill_turn'],
  furnace_crackle: ['furnace_crackle'],
  item_pickup: ['item_pickup'],
  item_drop: ['item_drop'],
  door_creak: ['door_creak'],
  sword_clash: ['sword_clash_0', 'sword_clash_1', 'sword_clash_2'],
  bow_twang: ['bow_twang_0', 'bow_twang_1'],
  war_horn: ['war_horn'],
  siege_hit: ['siege_hit'],
  mine_hoist: ['mill_turn'],
  bee_buzz: [],
};

export const AMBIENCE_BIRD_KEYS: readonly BirdCallId[] = [
  'amb_bird_0',
  'amb_bird_1',
  'amb_bird_2',
  'amb_bird_3',
];

export const TRACK_LABELS: Readonly<Record<MusicTrackId, string>> = {
  music_romans_pastoral: 'Sunlit Pastoral (Romans)',
  music_vikings_nordic: 'Fjord & Hearth (Vikings)',
  music_mayans_jungle: 'Canopy Dawn (Mayans)',
  music_menu_theme: 'Founding March (Overture)',
  music_skirmish_tension: 'Iron & Drums (Skirmish)',
};

export function getTrackLabel(trackId: MusicTrackId | string): string {
  return (TRACK_LABELS as Record<string, string>)[trackId] ?? trackId;
}

export function getFactionMusicPlaylist(nation?: string | null): MusicTrackId[] {
  switch (nation) {
    case 'romans':
    case 'trojans':
      return [
        'music_romans_pastoral',
        'music_menu_theme',
        'music_vikings_nordic',
        'music_mayans_jungle',
      ];
    case 'vikings':
      return [
        'music_vikings_nordic',
        'music_romans_pastoral',
        'music_menu_theme',
        'music_mayans_jungle',
      ];
    case 'mayans':
      return [
        'music_mayans_jungle',
        'music_romans_pastoral',
        'music_menu_theme',
        'music_vikings_nordic',
      ];
    case 'dark':
      return [
        'music_skirmish_tension',
        'music_vikings_nordic',
        'music_mayans_jungle',
      ];
    default:
      return [
        'music_menu_theme',
        'music_romans_pastoral',
        'music_vikings_nordic',
        'music_mayans_jungle',
      ];
  }
}

/**
 * Picks a variant cleanly without repeating the same variant consecutively.
 */
export function pickRoundRobinVariant(
  variants: readonly string[],
  cursorMap: Map<string, number>,
  key: string,
): string | null {
  if (variants.length === 0) return null;
  const idx = cursorMap.get(key) ?? 0;
  cursorMap.set(key, (idx + 1) % variants.length);
  return variants[idx % variants.length];
}

/**
 * Returns subtle stereo micro-pitch ratio perturbation (<= +/-4%) for human realism.
 */
export function computeHumanPitchRate(seedCounter: number, spread = 0.045): number {
  const wave = Math.sin(seedCounter * 12.9898) * 43758.5453;
  const frac = wave - Math.floor(wave); // [0..1)
  return 1.0 + (frac * 2.0 - 1.0) * spread;
}

/**
 * Hysteresis controller so brief isolated sword blows do not flip combat music,
 * while active skirmishes engage combat music smoothly and hold for a cooldown window.
 */
export class CombatMusicTracker {
  private engagementHeat = 0;
  private active = false;
  private holdTimerSec = 0;
  private readonly triggerThreshold: number;
  private readonly holdDurationSec: number;

  constructor(triggerThreshold = 2.0, holdDurationSec = 18.0) {
    this.triggerThreshold = triggerThreshold;
    this.holdDurationSec = holdDurationSec;
  }

  reportCombat(intensity = 1.0): void {
    this.engagementHeat = Math.min(8.0, this.engagementHeat + Math.max(0.25, intensity));
    if (this.engagementHeat >= this.triggerThreshold) {
      this.active = true;
      this.holdTimerSec = this.holdDurationSec;
    } else if (this.active) {
      this.holdTimerSec = Math.max(this.holdTimerSec, this.holdDurationSec * 0.65);
    }
  }

  setImmediate(combatActive: boolean): void {
    this.active = combatActive;
    this.holdTimerSec = combatActive ? this.holdDurationSec : 0;
    this.engagementHeat = combatActive ? this.triggerThreshold : 0;
  }

  tick(dt: number): boolean {
    if (dt <= 0) return this.active;
    this.engagementHeat = Math.max(0, this.engagementHeat - dt * 0.35);
    if (this.active) {
      this.holdTimerSec -= dt;
      if (this.holdTimerSec <= 0) {
        this.active = false;
        this.holdTimerSec = 0;
      }
    }
    return this.active;
  }

  isCombatMusicActive(): boolean {
    return this.active;
  }
}
