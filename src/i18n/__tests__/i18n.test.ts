import { detectLocale } from '../detectLocale';
import { TRANSLATIONS, EN_TRANSLATIONS, TranslationKey } from '../translations';
import { SUPPORTED_LOCALES } from '../types';

describe('Internationalization (EN / DE / FR / ES)', () => {
  test('all 4 locales contain 100% of English keys with non-empty strings', () => {
    const baseKeys = Object.keys(EN_TRANSLATIONS) as TranslationKey[];
    expect(baseKeys.length).toBeGreaterThan(40);
    for (const loc of SUPPORTED_LOCALES) {
      const dict = TRANSLATIONS[loc];
      for (const key of baseKeys) {
        expect(typeof dict[key]).toBe('string');
        expect(dict[key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('detectLocale respects saved override, browser languages, and falls back to en', () => {
    expect(detectLocale('de', ['en-US'])).toBe('de');
    expect(detectLocale(null, ['de-DE', 'en-US'])).toBe('de');
    expect(detectLocale(null, ['fr-CA'])).toBe('fr');
    expect(detectLocale(null, ['es-MX'])).toBe('es');
    expect(detectLocale(null, ['ja-JP', 'ko-KR'])).toBe('en');
    expect(detectLocale(undefined, undefined)).toBe('en');
  });
});
