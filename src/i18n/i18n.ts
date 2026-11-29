import { useEffect, useState } from 'preact/hooks';
import { Locale } from './types';
import { detectRuntimeLocale, LOCALE_STORAGE_KEY } from './detectLocale';
import { TRANSLATIONS, TranslationKey } from './translations';

type Listener = (locale: Locale) => void;

class I18nStore {
  private locale: Locale;
  private listeners = new Set<Listener>();

  constructor() {
    this.locale = detectRuntimeLocale();
  }

  getLocale(): Locale {
    return this.locale;
  }

  setLocale(next: Locale): void {
    if (next === this.locale) return;
    this.locale = next;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LOCALE_STORAGE_KEY, next);
      }
    } catch {
      // ignore storage errors in restricted environments
    }
    for (const fn of this.listeners) fn(next);
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  t(key: TranslationKey, vars?: Record<string, string | number>): string {
    let text = TRANSLATIONS[this.locale]?.[key] ?? TRANSLATIONS.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
      }
    }
    return text;
  }
}

export const i18n = new I18nStore();

export function useTranslation() {
  const [locale, setLocaleState] = useState<Locale>(() => i18n.getLocale());
  useEffect(() => i18n.subscribe(setLocaleState), []);
  return {
    locale,
    setLocale: (l: Locale) => i18n.setLocale(l),
    t: (key: TranslationKey, vars?: Record<string, string | number>) => i18n.t(key, vars),
  };
}
