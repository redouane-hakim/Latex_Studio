// Local application state only: no project paths, content, or telemetry.
import { readFile } from "node:fs/promises";
import { atomic } from "./projects.mjs";
export function completionHistory(file) {
  let pending = Promise.resolve();
  let state;
  async function load() {
    if (state) return state;
    try {
      const raw = JSON.parse(await readFile(file, "utf8"));
      state = Array.isArray(raw)
        ? raw
            .filter(
              (x) =>
                x &&
                typeof x.command === "string" &&
                /^[A-Za-z@]{1,80}$/.test(x.command) &&
                Number.isInteger(x.count) &&
                x.count > 0 &&
                x.count <= 10000 &&
                Number.isFinite(x.last) &&
                x.last >= 0,
            )
            .slice(0, 256)
        : [];
    } catch {
      state = [];
    }
    return state;
  }
  return {
    async read() {
      await pending;
      return load();
    },
    record(command) {
      if (typeof command !== "string" || !/^[A-Za-z@]{1,80}$/.test(command))
        throw Error("Commande LaTeX invalide.");
      const operation = pending.then(async () => {
        const previous = await load();
        const match = previous.find((x) => x.command === command);
        const next = [
          {
            command,
            count: Math.min(10000, (match?.count ?? 0) + 1),
            last: Date.now(),
          },
          ...previous.filter((x) => x.command !== command),
        ].slice(0, 256);
        await atomic(file, JSON.stringify(next));
        state = next;
        return next;
      });
      pending = operation.then(
        () => {},
        () => {},
      );
      return operation;
    },
  };
}
