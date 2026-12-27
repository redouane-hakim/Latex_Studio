"""Optional real-PDF regression checker for the synthetic border matrix.

Requires PyMuPDF and a Tectonic installation with the Studio's packages cached.
Export fixtures first:
  LATEXED_BORDER_FIXTURES=/tmp/borders.json npm --workspace frontend test
  python scripts/verify-table-borders.py /tmp/borders.json --engine tectonic

Each distinct LaTeX result is compiled and inspected geometrically, independently
of the table generator. No screenshot comparisons or OCR are needed.
"""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import fitz


def unique_fixtures(paths):
    unique = {}
    for path in paths:
        for fixture in json.loads(path.read_text(encoding="utf-8")):
            previous = unique.get(fixture["tex"])
            if previous is not None and previous["edges"] != fixture["edges"]:
                raise AssertionError("Identical TeX represents different edge matrices")
            unique[fixture["tex"]] = fixture
    return list(unique.values())


def inspect_page(page, fixture, merged):
    edges = fixture["edges"]
    nr, nc = len(edges["vertical"]), len(edges["horizontal"][0])
    words = {w[4]: w for w in page.get_text("words") if w[4].startswith("R")}
    assert len(words) == nr * nc - (3 if merged else 0), "missing or duplicated content"
    # Merged fixtures keep row 1 and column 1 as reference cells.
    xs = [
        [
            (words[f"R{1 if merged else r + 1}C{c + 1}"][0]
             + words[f"R{1 if merged else r + 1}C{c + 1}"][2]) / 2
            for c in range(nc)
        ]
        for r in range(nr)
    ]
    ys = [(words[f"R{r + 1}C1"][1] + words[f"R{r + 1}C1"][3]) / 2 for r in range(nr)]
    horizontal, vertical = [], []
    for drawing in page.get_drawings():
        rect = drawing["rect"]
        if rect.width > 1 and rect.height < 0.1:
            horizontal.append((rect.x0, rect.x1, rect.y0))
        elif rect.height > 1 and rect.width < 0.1:
            vertical.append((rect.x0, rect.y0, rect.y1))

    for r, y in enumerate(ys):
        counts = [0] * (nc + 1)
        for x, y0, y1 in vertical:
            if not y0 < y < y1:
                continue
            c = sum(x > center for center in xs[r])
            counts[c] += 1
            # Wherever a horizontal edge should meet this vertical rule,
            # verify the actual PDF has no gap at the intersection.
            for k, endpoint in ((r, y0), (r + 1, y1)):
                touches = any(edges["horizontal"][k][j] for j in (c - 1, c) if 0 <= j < nc)
                if touches:
                    assert any(
                        abs(hy - endpoint) < 0.7 and x0 - 0.7 <= x <= x1 + 0.7
                        for x0, x1, hy in horizontal
                    ), f"disconnected intersection at row {r}, boundary {c}"
        assert counts == list(map(int, edges["vertical"][r])), f"vertical rules at row {r}"

    for r in range(nr + 1):
        low = ys[r - 1] if r else -1
        high = ys[r] if r < nr else page.rect.height
        actual = [
            any(low < y < high and x0 <= x <= x1 for x0, x1, y in horizontal)
            for x in xs[min(r, nr - 1)]
        ]
        assert actual == edges["horizontal"][r], f"horizontal rules at boundary {r}"
    # The article fixture's text width is 345 TeX pt, or ~343.71 PDF pt.
    # Only compare when an actual full-width rule is available to measure.
    if fixture["width"] != "natural" and any(all(row) for row in edges["horizontal"]):
        assert abs(max(x1 - x0 for x0, x1, _ in horizontal) - 345 * 72 / 72.27) < 0.25, "wrong table width"


def check_group(fixtures, engine, merged):
    with tempfile.TemporaryDirectory(prefix="studio-border-pdf-") as temp:
        work = Path(temp)
        source = work / "matrix.tex"
        source.write_text(
            r"\documentclass{article}\usepackage{array,tabularx,booktabs,multirow,makecell}\begin{document}"
            + "\n"
            + "\n".join(r"\noindent " + item["tex"] + "\n" + r"\newpage" for item in fixtures)
            + "\n" + r"\end{document}",
            encoding="utf-8",
        )
        result = subprocess.run(
            [engine, "--only-cached", source.name], cwd=work,
            capture_output=True, text=True, encoding="utf-8", errors="replace",
        )
        assert result.returncode == 0, result.stdout + result.stderr
        assert "Overfull" not in result.stdout + result.stderr, result.stdout + result.stderr
        with fitz.open(work / "matrix.pdf") as pdf:
            assert len(pdf) == len(fixtures), "table unexpectedly split or missing"
            for i, (page, fixture) in enumerate(zip(pdf, fixtures)):
                try:
                    inspect_page(page, fixture, merged)
                except AssertionError as error:
                    raise AssertionError(f"PDF page {i + 1}: {error}\n{fixture['tex']}") from error
    return len(fixtures)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("fixtures", type=Path, help="LATEXED_BORDER_FIXTURES export")
    parser.add_argument("--engine", default="tectonic")
    args = parser.parse_args()
    engine = str(Path(args.engine).resolve()) if Path(args.engine).is_file() else args.engine
    normal = unique_fixtures([args.fixtures, Path(str(args.fixtures) + ".2x2"), Path(str(args.fixtures) + ".limits")])
    merged = unique_fixtures([Path(str(args.fixtures) + ".merged")])
    total = check_group(normal, engine, False) + check_group(merged, engine, True)
    print(f"{total} distinct PDF tables: contents, edges, intersections and full width verified.")


if __name__ == "__main__":
    main()
