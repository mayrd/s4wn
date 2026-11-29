import { Locale, SUPPORTED_LOCALES } from './types';

export const LOCALE_STORAGE_KEY = 's4wn_locale';

export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const prefix = raw.toLowerCase().trim().slice(0, 2) as Locale;
  return (SUPPORTED_LOCALES as readonly string[]).includes(prefix) ? prefix : null;
}

/**
 * Pure locale detection:
 * 1. Explicit saved user preference (localStorage)
 * 2. Browser languages list (`navigator.languages` / `navigator.language`)
 * 3. Fallback `'en'`
 */
export function detectLocale(
  savedOverride?: string | null,
  browserLanguages?: readonly string[] | null,
): Locale {
  const fromSaved = normalizeLocale(savedOverride);
  if (fromSaved) return fromSaved;

  if (browserLanguages && browserLanguages.length > 0) {
    for (const lang of browserLanguages) {
      const matched = normalizeLocale(lang);
      if (matched) return matched;
    }
  }
  return 'en';
}

export function detectRuntimeLocale(): Locale {
  let saved: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    }
  } catch {
    saved = null;
  }
  const navLangs: string[] = [];
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) {
      navLangs.push(...navigator.languages);
    }
    if (navigator.language) {
      navLangs.push(navigator.language);
    }
  }
  return detectLocale(saved, navLangs);
}
