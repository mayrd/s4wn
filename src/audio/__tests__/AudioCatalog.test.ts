import { AUDIO_AMBIENCE, AUDIO_MUSIC, AUDIO_SFX } from '../../app/AssetManifest';
import {
  AMBIENCE_BIRD_KEYS,
  CombatMusicTracker,
  FOLEY_AUDIO_VARIANTS,
  type MusicTrackId,
  UI_AUDIO_VARIANTS,
  computeHumanPitchRate,
  getFactionMusicPlaylist,
  getTrackLabel,
  pickRoundRobinVariant,
} from '../AudioCatalog';

describe('AudioCatalog', () => {
  test('pickRoundRobinVariant cycles evenly without adjacent duplicates', () => {
    const cursors = new Map<string, number>();
    const variants = ['axe_chop_0', 'axe_chop_1', 'axe_chop_2'] as const;
    const seq = [
      pickRoundRobinVariant(variants, cursors, 'axe'),
      pickRoundRobinVariant(variants, cursors, 'axe'),
      pickRoundRobinVariant(variants, cursors, 'axe'),
      pickRoundRobinVariant(variants, cursors, 'axe'),
    ];
    expect(seq).toEqual(['axe_chop_0', 'axe_chop_1', 'axe_chop_2', 'axe_chop_0']);
    expect(pickRoundRobinVariant([], cursors, 'empty')).toBeNull();
  });

  test('getFactionMusicPlaylist prioritizes the active faction theme', () => {
    expect(getFactionMusicPlaylist('romans')[0]).toBe('music_romans_pastoral');
    expect(getFactionMusicPlaylist('vikings')[0]).toBe('music_vikings_nordic');
    expect(getFactionMusicPlaylist('mayans')[0]).toBe('music_mayans_jungle');
    expect(getFactionMusicPlaylist('dark')[0]).toBe('music_skirmish_tension');
    expect(getFactionMusicPlaylist(null)[0]).toBe('music_menu_theme');
  });

  test('getTrackLabel maps every MusicTrackId to a readable label', () => {
    const ids: MusicTrackId[] = [
      'music_romans_pastoral',
      'music_vikings_nordic',
      'music_mayans_jungle',
      'music_menu_theme',
      'music_skirmish_tension',
    ];
    for (const id of ids) {
      const label = getTrackLabel(id);
      expect(label.length).toBeGreaterThan(5);
      expect(label).not.toBe(id);
    }
  });

  test('computeHumanPitchRate stays within symmetric spread bounds', () => {
    const spread = 0.045;
    for (let i = 0; i < 40; i++) {
      const r = computeHumanPitchRate(i, spread);
      expect(r).toBeGreaterThanOrEqual(1 - spread - 1e-6);
      expect(r).toBeLessThanOrEqual(1 + spread + 1e-6);
    }
  });

  test('CombatMusicTracker hysteresis prevents rapid toggling on brief hits', () => {
    const tracker = new CombatMusicTracker(2.0, 10.0);
    expect(tracker.isCombatMusicActive()).toBe(false);

    // Single isolated hit should stay calm
    tracker.reportCombat(0.8);
    expect(tracker.isCombatMusicActive()).toBe(false);

    // Sustained skirmish triggers combat music
    tracker.reportCombat(1.5);
    expect(tracker.isCombatMusicActive()).toBe(true);

    // Remains engaged during cooldown
    expect(tracker.tick(5.0)).toBe(true);
    // Decays smoothly back to peacetime after hold window expires
    expect(tracker.tick(6.0)).toBe(false);

    tracker.setImmediate(true);
    expect(tracker.isCombatMusicActive()).toBe(true);
    tracker.setImmediate(false);
    expect(tracker.isCombatMusicActive()).toBe(false);
  });

  test('every catalog audio variant key exists in AssetManifest manifests', () => {
    const sfxKeys = new Set(Object.keys(AUDIO_SFX));
    for (const list of Object.values(UI_AUDIO_VARIANTS)) {
      expect(list.length).toBeGreaterThan(0);
      for (const key of list) expect(sfxKeys.has(key)).toBe(true);
    }
    for (const list of Object.values(FOLEY_AUDIO_VARIANTS)) {
      for (const key of list) expect(sfxKeys.has(key)).toBe(true);
    }
    const ambKeys = new Set(Object.keys(AUDIO_AMBIENCE));
    for (const bird of AMBIENCE_BIRD_KEYS) {
      expect(ambKeys.has(bird)).toBe(true);
    }
    expect(Object.keys(AUDIO_MUSIC)).toHaveLength(5);
  });
});
