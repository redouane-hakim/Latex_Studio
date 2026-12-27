import { describe, expect, it } from 'vitest';
import { addDependencies, dependencyLines, insertReference, previewDocument } from './workshop';
describe('shared workshop integration', () => {
  it('adds only missing packages and libraries to a master', () => {
    const text =
      '\\documentclass{article}\n\\usepackage[demo]{graphicx,tikz}\n\\usetikzlibrary{arrows.meta}\n% \\usepackage{booktabs}\n\\begin{document}\nbody\n\\end{document}';
    const deps = {
      packages: ['tikz', 'booktabs', 'booktabs'],
      libraries: ['arrows.meta', 'shapes.geometric'],
    };
    const updated = addDependencies(text, deps);
    expect(updated.match(/\\usepackage\{booktabs\}/g)).toHaveLength(2); // comment and actual declaration
    expect(updated.match(/\\usetikzlibrary\{shapes.geometric\}/g)).toHaveLength(1);
    expect(addDependencies(updated, deps)).toBe(updated);
    expect(dependencyLines(updated, deps)).toEqual([]);
  });
  it('inserts at cursor, avoids duplicate input and places outside-preamble requests in body', () => {
    const text = '\\begin{document}\nhello world\n\\end{document}';
    const at = text.indexOf('world');
    const result = insertReference(text, 'Tableau/data.tex', at, at);
    expect(result).toContain('hello \\input{Tableau/data.tex}world');
    expect(insertReference(result, 'Tableau/data.tex', at, at)).toBe(result);
    const pre = insertReference(text, 'Tableau/data.tex', 0, 0);
    expect(pre.indexOf('\\input{Tableau/data.tex}')).toBeGreaterThan(pre.indexOf('hello world'));
    expect(pre.indexOf('\\input{Tableau/data.tex}')).toBeLessThan(pre.indexOf('\\end{document}'));
  });
  it('builds a complete independent document without master imports', () => {
    const result = previewDocument('\\begin{tabular}{c} A\\\\ \\end{tabular}', {
      packages: ['booktabs'],
      libraries: [],
    });
    expect(result).toContain('\\documentclass{article}');
    expect(result).toContain('\\usepackage{booktabs}');
    expect(result).toContain('\\end{document}');
  });
});
