export type Mark = { file: string; line: number; page: number; x: number; y: number };
export function parseSyncTex(source: string): Mark[] {
  const files = new Map<number, string>(),
    marks: Mark[] = [];
  let page = 0,
    unit = 1,
    mag = 1000,
    xOffset = 0,
    yOffset = 0,
    lastY = 0;
  for (const row of source.split(/\r?\n/)) {
    const input = /^Input:(\d+):(.+)$/.exec(row);
    if (input) {
      files.set(Number(input[1]), String(input[2]).replaceAll('\\', '/'));
      continue;
    }
    const setting = /^(Unit|Magnification|X Offset|Y Offset):(-?\d+)/.exec(row);
    if (setting) {
      const v = Number(setting[2]);
      switch (setting[1]) {
        case 'Unit':
          unit = v;
          break;
        case 'Magnification':
          mag = v;
          break;
        case 'X Offset':
          xOffset = v;
          break;
        case 'Y Offset':
          yOffset = v;
      }
      continue;
    }
    if (row.startsWith('{')) {
      page = Number(row.slice(1));
      lastY = 0;
      continue;
    }
    if (row.startsWith('}')) {
      page = 0;
      continue;
    }
    const m = /^[[(hvxkg$](\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+|=)/.exec(row);
    if (!page || !m) continue;
    const file = files.get(Number(m[1]));
    if (m[4] !== '=') lastY = Number(m[4]);
    if (!file?.toLowerCase().endsWith('.tex')) continue;
    const scale = (unit * mag) / 1000 / 65781.76;
    marks.push({
      file,
      line: Number(m[2]),
      page,
      x: (Number(m[3]) + xOffset) * scale,
      y: (lastY + yOffset) * scale,
    });
  }
  return marks;
}
export function projectName(path: string, names: string[]): string | undefined {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '');
  if (names.includes(normalized)) return normalized;
  return names.filter((n) => normalized.endsWith('/' + n)).sort((a, b) => b.length - a.length)[0];
}
