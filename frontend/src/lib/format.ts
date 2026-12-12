import { isCommandError } from './api';

/** Dernier élément d'un chemin, avec `/` ou `\` comme séparateur. */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/**
 * Message à afficher pour une erreur de commande : la traduction du code si elle
 * existe, sinon le message de secours du moteur, sinon un message générique.
 */
export function describeError(error: unknown, t: (key: string) => string): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (isCommandError(error)) {
    const key = `error.${error.code}`;
    const translated = t(key);
    return translated === key ? error.message : translated;
  }
  return t('error.internal');
}
