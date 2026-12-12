import { describe, expect, it } from 'vitest';
import { baseName, describeError } from './format';

const t = (key: string): string => (key === 'error.timeout' ? 'Délai dépassé' : key);

describe('baseName', () => {
  it('garde le dernier élément, quel que soit le séparateur', () => {
    expect(baseName('/proj/chap/section2.tex')).toBe('section2.tex');
    expect(baseName('C:\\proj\\a.tex')).toBe('a.tex');
    expect(baseName('main.tex')).toBe('main.tex');
  });
});

describe('describeError', () => {
  it('traduit un code connu', () => {
    expect(describeError({ code: 'timeout', message: 'delai' }, t)).toBe('Délai dépassé');
  });
  it('retombe sur le message du moteur pour un code inconnu', () => {
    expect(describeError({ code: 'nouveau', message: 'Message de secours' }, t)).toBe(
      'Message de secours',
    );
  });
  it('conserve les détails disponibles et utilise le message générique en dernier recours', () => {
    expect(describeError(new Error('boom'), t)).toBe('boom');
    expect(describeError('texte', t)).toBe('texte');
    expect(describeError(null, t)).toBe('error.internal');
  });
});
