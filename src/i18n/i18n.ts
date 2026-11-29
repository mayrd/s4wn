import { useEffect, useState } from 'preact/hooks';
import { Locale } from './types';
import { TranslationKey } from './translations';
import { i18n } from './store';

export { i18n };

export function useTranslation() {
  const [locale, setLocaleState] = useState<Locale>(() => i18n.getLocale());
  useEffect(() => i18n.subscribe(setLocaleState), []);
  return {
    locale,
    setLocale: (l: Locale) => i18n.setLocale(l),
    t: (key: TranslationKey, vars?: Record<string, string | number>) => i18n.t(key, vars),
  };
}
