import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { completionHistory } from "./completion-history.mjs";
test("history survives restart, parallel increments are serialized, corrupt history is nonfatal", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "latexed-history-"));
  try {
    const file = path.join(dir, "history.json");
    const first = completionHistory(file);
    assert.deepEqual(await first.read(), []);
    await Promise.all([
      first.record("section"),
      first.record("section"),
      first.record("caption"),
    ]);
    const second = completionHistory(file);
    const saved = await second.read();
    assert.equal(saved.find((x) => x.command === "section").count, 2);
    assert.equal(saved[0].command, "caption");
    assert.throws(() => second.record("../private"));
    assert.deepEqual(
      Object.keys(JSON.parse(await readFile(file, "utf8"))[0]).sort(),
      ["command", "count", "last"],
    );
    await writeFile(file, "broken");
    assert.deepEqual(await completionHistory(file).read(), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
