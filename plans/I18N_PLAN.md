# Internationalization (i18n) Plan — EN / DE / FR / ES

## Goal
Translate the entire S4WN user interface into **English (`en`)**, **German (`de`)**, **French (`fr`)**, and **Spanish (`es`)**, automatically detecting the user's browser language on first visit while allowing manual switching at any time in Settings.

---

## 1. Architecture (`src/i18n/`)

| File | Responsibility |
|---|---|
| `src/i18n/types.ts` | `Locale = 'en' | 'de' | 'fr' | 'es'`, `TranslationKey` union derived strictly from the English base dictionary (compile-time guarantee that zero keys are missing). |
| `src/i18n/detectLocale.ts` | Pure helper: checks `localStorage.getItem('s4wn_locale')` first, then matches `navigator.languages` / `navigator.language` prefix (`de` → `'de'`, `fr` → `'fr'`, `es` → `'es'`, fallback `'en'`). |
| `src/i18n/locales/en.ts` | Authoritative English base strings (menus, HUD, buildings, units, resources, tooltips, tutorial steps, status toasts, settings, map editor). |
| `src/i18n/locales/de.ts` | Authentic *Die Siedler IV* German terminology (Holzfällerhütte, Sägewerk, Wohnhaus, Pionier, Geologe, Burg, Wachturm, etc. — cross-checked against `BASE.md`). |
| `src/i18n/locales/fr.ts` | Authentic French RTS terminology (*Les Colons IV* style: Bûcheron, Scierie, Maison, Pionnier, Géologue, Château, Tour de garde). |
| `src/i18n/locales/es.ts` | Authentic Spanish RTS terminology (Leñador, Aserradero, Residencia, Pionero, Geólogo, Castillo, Torre de guardia). |
| `src/i18n/i18n.ts` | Reactive `I18nStore` (`getLocale()`, `setLocale(loc)`, `t(key, vars?)`, `subscribe()`) + Preact `useTranslation()` hook so switching language re-renders every panel immediately without reloading the match. |

---

## 2. Browser Detection & Settings UI
1. **Auto-Detection on Boot:**
   - Read `localStorage.getItem('s4wn_locale')`.
   - If unset, inspect `navigator.languages ?? [navigator.language]` and pick the first supported 2-letter language code (`en`, `de`, `fr`, `es`), defaulting to `'en'`.
2. **Manual Language Switcher in Settings (`PauseModal.tsx`) & `MainMenu.tsx`:**
   - Add a **Language / Sprache / Langue / Idioma** selector (`🇬🇧 English`, `🇩🇪 Deutsch`, `🇫🇷 Français`, `🇪🇸 Español`) inside `PauseModal.tsx` (Settings section) and a compact language selector in the corner of `MainMenu.tsx`.
   - Selecting a language immediately persists to `localStorage` (`s4wn_locale`) and updates all visible UI labels, building/resource names, and tooltips live.

---

## 3. Translation Coverage Checklist
- [ ] `MainMenu.tsx` (faction names & taglines, map sizes, seasonal themes, buttons, controls hints)
- [ ] `TopBar.tsx` (resource labels, population, speed, buttons)
- [ ] `BuildPanel.tsx` (tab names, all building names & costs, recruit unit names & costs, divine spells)
- [ ] `SelectionPanel.tsx` (building status, production inputs/outputs, garrison controls, unit stances, Pioneer/Geologist actions)
- [ ] `EconomyPanel.tsx` (goods distribution priority matrix)
- [ ] `PauseModal.tsx` (Settings, Graphics Quality, Audio sliders, Save/Load slots, Replay export, Language switcher)
- [ ] `TutorialBanner.tsx` (all 7 Roman tutorial steps)
- [ ] `MapEditorApp.tsx` (brushes, sizes, themes, toolbar actions)
- [ ] `GameController.ts` status toasts & victory/defeat modals

---

## 4. Verification
- Pure Jest unit test (`src/i18n/__tests__/i18n.test.ts`):
  - Verifies `de`, `fr`, `es` contain 100% of `en` keys with non-empty strings.
  - Verifies `detectLocale()` handles `'de-DE'`, `'fr-CA'`, `'es-MX'`, `'ja-JP'` (fallback `'en'`), and `localStorage` overrides.
  - Verifies interpolation (`t('toast.recruited', { unit: 'Geologe' })`).
