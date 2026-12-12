/**
 * Cœur de l'internationalisation : fonctions pures, sans état, testables seules.
 * L'état réactif (langue courante) est dans `i18n.svelte.ts`.
 */

export const LANGUAGES = ['fr', 'en', 'ar'] as const;
export type Language = (typeof LANGUAGES)[number];
export type Direction = 'ltr' | 'rtl';
export type Dictionary = { [key: string]: string | Dictionary };
export type Params = Record<string, string | number>;

export const DEFAULT_LANGUAGE: Language = 'fr';

/** Marques Unicode qui isolent une valeur insérée dans une phrase (FSI … PDI). */
const ISOLATE_START = '\u2068';
const ISOLATE_END = '\u2069';

export function isLanguage(value: string): value is Language {
  return (LANGUAGES as readonly string[]).includes(value);
}

/** Sens d'écriture : seul l'arabe s'écrit de droite à gauche. */
export function directionOf(language: Language): Direction {
  return language === 'ar' ? 'rtl' : 'ltr';
}

/**
 * Choisit la première langue prise en charge parmi les préférences du système
 * (`fr-FR` → `fr`). Retourne la langue par défaut si aucune ne convient.
 */
export function detectLanguage(candidates: readonly string[]): Language {
  for (const candidate of candidates) {
    const primary = candidate.split(/[-_]/)[0]?.toLowerCase() ?? '';
    if (isLanguage(primary)) {
      return primary;
    }
  }
  return DEFAULT_LANGUAGE;
}

/** Cherche une clé à points (`status.ok`) dans un dictionnaire imbriqué. */
export function lookup(dictionary: Dictionary, key: string): string | undefined {
  let current: string | Dictionary | undefined = dictionary;
  for (const part of key.split('.')) {
    if (typeof current !== 'object') {
      return undefined;
    }
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

/**
 * Traduit une clé et remplace les `{paramètres}`. Si la clé est absente, renvoie
 * la clé elle-même (visible à l'écran, donc repérée vite en test).
 * Les valeurs insérées sont isolées pour ne pas casser l'ordre BiDi
 * d'une phrase arabe qui contient un nombre ou un mot latin.
 */
export function translate(dictionary: Dictionary, key: string, params: Params = {}): string {
  const template = lookup(dictionary, key);
  if (template === undefined) {
    return key;
  }
  return template.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = params[name];
    return value === undefined ? placeholder : `${ISOLATE_START}${String(value)}${ISOLATE_END}`;
  });
}
