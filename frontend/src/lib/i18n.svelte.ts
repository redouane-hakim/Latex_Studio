import ar from '@locales/ar.json';
import en from '@locales/en.json';
import fr from '@locales/fr.json';
import {
  detectLanguage,
  isLanguage,
  directionOf,
  translate,
  type Dictionary,
  type Direction,
  type Language,
  type Params,
} from './i18n-core';

const dictionaries: Record<Language, Dictionary> = { fr, en, ar };

// Phase 0 : la langue n'est pas encore mémorisée entre deux lancements.
// Elle sera stockée dans SQLite (table `settings`) en phase 3.
const saved = localStorage.getItem('latexed.language') ?? '';
let current = $state<Language>(isLanguage(saved) ? saved : detectLanguage(navigator.languages));

/** Langue courante de l'interface et fonction de traduction (réactives). */
export const i18n = {
  get language(): Language {
    return current;
  },
  get direction(): Direction {
    return directionOf(current);
  },
  set(language: Language): void {
    localStorage.setItem('latexed.language', language);
    current = language;
  },
  t(key: string, params?: Params): string {
    return translate(dictionaries[current], key, params);
  },
};
