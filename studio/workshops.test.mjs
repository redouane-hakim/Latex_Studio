import { test } from "node:test";
import { strict as assert } from "node:assert";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { Project } from "./projects.mjs";
import { workshopWrite, workshopPreview } from "./workshops.mjs";
test("pair write handles creation, conflict, update and traversal without partial writes", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "workshop-test-"));
  try {
    const p = new Project(root, "main.tex", path.join(root, "data"));
    const model = {
      name: "Tableau/test.tab.json",
      original: null,
      content: "model",
    };
    const tex = { name: "Tableau/test.tex", original: null, content: "tex" };
    await workshopWrite(p, [model, tex]);
    assert.equal(await p.read(model.name), "model");
    assert.equal(await p.read(tex.name), "tex");
    await fs.writeFile(path.join(root, tex.name), "manual");
    await assert.rejects(
      workshopWrite(p, [
        { ...model, original: "model", content: "edited" },
        { ...tex, original: "tex", content: "overwrite" },
      ]),
      /a changé/,
    );
    assert.equal(await p.read(model.name), "model");
    assert.equal(await p.read(tex.name), "manual");
    await assert.rejects(
      workshopWrite(p, [
        { ...model, name: "Tableau/new.tab.json" },
        { ...tex, name: "../escape.tex" },
      ]),
    );
    assert.ok(!(await p.files()).includes("Tableau/new.tab.json"));
    await workshopWrite(p, [
      { ...model, original: "model", content: "edited" },
      { ...tex, original: "manual", content: "updated" },
    ]);
    assert.equal(await p.read(model.name), "edited");
    assert.equal(await p.read(tex.name), "updated");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
test(
  "actual isolated Tectonic preview (opt-in test environment)",
  { skip: !process.env.LATEXED_TECTONIC },
  async () => {
    const temp = await fs.mkdtemp(
      path.join(os.tmpdir(), "workshop-preview-test-"),
    );
    const cache = process.env.TECTONIC_CACHE_DIR;
    try {
      const result = await workshopPreview(
        { temp, cache, fonts: {}, engine: process.env.LATEXED_TECTONIC },
        "\\documentclass{article}\n\\begin{document}Hello\\end{document}",
        false,
      );
      assert.equal(result.success, true, result.log);
      assert.equal(Buffer.from(result.pdf).subarray(0, 4).toString(), "%PDF");
      assert.deepEqual(await fs.readdir(temp), []);
    } finally {
      await fs.rm(temp, { recursive: true, force: true });
    }
  },
);
