import { expect, it } from 'vitest';
import { parseSyncTex, projectName } from './synctex';
it('maps nested Windows sources and compressed vertical coordinates', () => {
  const marks = parseSyncTex(
    'Input:2:C:\\p\\s\\a.tex\nUnit:1\n{3\nx2,4:65782,131564\nx2,5:0,=\n}3',
  );
  expect(marks).toHaveLength(2);
  expect(marks[1]?.y).toBeCloseTo(2);
  expect(projectName(marks[0]?.file ?? '', ['a.tex', 's/a.tex'])).toBe('s/a.tex');
});
