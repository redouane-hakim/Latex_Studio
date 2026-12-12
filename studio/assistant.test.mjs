import test from "node:test";
import assert from "node:assert/strict";
import { assist, models } from "./assistant.mjs";

test("assistant local : filtre les modèles distants et envoie seulement le contexte prévu", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url, options.body]);
    return Response.json(
      url.endsWith("/tags")
        ? {
            models: [
              { name: "modele-local" },
              { name: "service:cloud" },
              { name: "distant", remote_host: "example.com" },
            ],
          }
        : { message: { content: "Proposition LaTeX" } },
    );
  });
  assert.deepEqual(await models(), ["modele-local"]);
  assert.equal(
    await assist({
      model: "modele-local",
      prompt: "Reformuler",
      source: "Source",
      selection: "Extrait",
      filename: "main.tex",
      language: "fr",
      log: "Erreur",
    }),
    "Proposition LaTeX",
  );
  const [url, body] = requests.at(-1);
  assert.equal(url, "http://127.0.0.1:11434/api/chat");
  assert.match(JSON.parse(body).messages[1].content, /Extrait/);
  await assert.rejects(
    () => assist({ model: "service:cloud", prompt: "ok" }),
    /installé/,
  );
});
