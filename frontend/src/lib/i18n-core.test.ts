import { describe, expect, it } from 'vitest';
import ar from '@locales/ar.json';
import en from '@locales/en.json';
import fr from '@locales/fr.json';
import { detectLanguage, directionOf, lookup, translate, type Dictionary } from './i18n-core';

const sample: Dictionary = { a: { b: 'valeur' }, c: 'Version {version}' };

function keysOf(dictionary: Dictionary, prefix = ''): string[] {
  return Object.entries(dictionary).flatMap(([name, value]) => {
    const path = prefix ? `${prefix}.${name}` : name;
    return typeof value === 'string' ? [path] : keysOf(value, path);
  });
}

describe('lookup', () => {
  it('trouve une clé imbriquée', () => {
    expect(lookup(sample, 'a.b')).toBe('valeur');
  });
  it('renvoie undefined pour une clé absente ou non terminale', () => {
    expect(lookup(sample, 'a.x')).toBeUndefined();
    expect(lookup(sample, 'a')).toBeUndefined();
  });
});

describe('translate', () => {
  it('isole la valeur insérée pour le bidi', () => {
    expect(translate(sample, 'c', { version: '0.1.0' })).toBe('Version \u20680.1.0\u2069');
  });
  it('renvoie la clé quand la traduction manque', () => {
    expect(translate(sample, 'absent.cle')).toBe('absent.cle');
  });
  it('laisse le paramètre intact quand la valeur manque', () => {
    expect(translate(sample, 'c')).toBe('Version {version}');
  });
});

describe('langue', () => {
  it("seul l'arabe est de droite à gauche", () => {
    expect(directionOf('ar')).toBe('rtl');
    expect(directionOf('fr')).toBe('ltr');
    expect(directionOf('en')).toBe('ltr');
  });
  it('détecte la première langue prise en charge', () => {
    expect(detectLanguage(['de-DE', 'ar-MA', 'en'])).toBe('ar');
    expect(detectLanguage(['fr-FR'])).toBe('fr');
  });
  it('retombe sur le français par défaut', () => {
    expect(detectLanguage(['de', 'ja'])).toBe('fr');
    expect(detectLanguage([])).toBe('fr');
  });
});

describe('catalogues', () => {
  it('fr, en et ar ont exactement les mêmes clés', () => {
    const reference = keysOf(fr).sort();
    expect(keysOf(en).sort()).toEqual(reference);
    expect(keysOf(ar).sort()).toEqual(reference);
  });
});
