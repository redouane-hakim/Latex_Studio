import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";
import { atomic } from "./projects.mjs";

const options = {
  theme: ["dark", "light", "system"],
  layout: ["split", "source", "pdf"],
  engine: ["tectonic", "pdflatex", "xelatex", "lualatex"],
  packages: ["auto", "offline"],
};
export const defaults = {
  theme: "dark",
  layout: "split",
  engine: "tectonic",
  packages: "auto",
  automatic: false,
};
function filename(project) {
  const folder = createHash("sha256").update(project.root).digest("hex");
  return path.join(
    path.dirname(path.dirname(project.stateDir)),
    "folders",
    folder,
    "settings.json",
  );
}
export async function folderSettings(project) {
  try {
    return {
      ...defaults,
      ...JSON.parse(await fs.readFile(filename(project), "utf8")),
    };
  } catch (e) {
    if (e.code === "ENOENT") return { ...defaults };
    throw e;
  }
}
export async function writeSettings(project, value) {
  const config = {};
  for (const [key, allowed] of Object.entries(options)) {
    if (!allowed.includes(value[key]))
      throw Error("Réglage de projet invalide.");
    config[key] = value[key];
  }
  config.automatic = value.automatic === true;
  const file = filename(project);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await atomic(file, JSON.stringify(config));
  return config;
}
