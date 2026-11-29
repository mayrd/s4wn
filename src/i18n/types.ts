export type Locale = 'en' | 'de' | 'fr' | 'es';

export interface LocaleOption {
  code: Locale;
  label: string;
  flag: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'en', label: 'English', flag: '🇬🇧' },
  { code: 'de', label: 'Deutsch', flag: '🇩🇪' },
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
] as const;

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'de', 'fr', 'es'];
