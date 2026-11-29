import {
  THEME_ORDER,
  VISUAL_THEMES,
  getVisualTheme,
  nextThemeId,
} from '../VisualThemes';

describe('VisualThemes', () => {
  it('defines all 4 seasonal & atmospheric themes with valid RGB channels', () => {
    expect(THEME_ORDER).toEqual(['spring', 'autumn', 'winter', 'dark']);
    for (const id of THEME_ORDER) {
      const t = VISUAL_THEMES[id];
      expect(t.id).toBe(id);
      expect(t.label.length).toBeGreaterThan(0);
      expect(t.skyColor).toHaveLength(3);
      expect(t.terrainTint).toHaveLength(3);
      expect(t.gritTint).toHaveLength(3);
      expect(t.cliffTint).toHaveLength(3);
      expect(t.fogDensity).toBeGreaterThan(0);
    }
  });

  it('cycles cleanly through all themes via nextThemeId', () => {
    expect(nextThemeId('spring')).toBe('autumn');
    expect(nextThemeId('autumn')).toBe('winter');
    expect(nextThemeId('winter')).toBe('dark');
    expect(nextThemeId('dark')).toBe('spring');
    expect(getVisualTheme('winter').label).toBe('Winter Snow');
  });
});
