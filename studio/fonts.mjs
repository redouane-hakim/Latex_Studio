import path from "node:path";
import * as fs from "node:fs/promises";
import { atomic } from "./projects.mjs";
import { createHash } from "node:crypto";

function xmlPath(value) {
  return value
    .replaceAll("\\", "/")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
export async function fontEnvironment(base, data) {
  const kit = path.join(base, "runtime", "fonts", "latin-modern");
  await fs.access(path.join(kit, "lmroman10-regular.otf"));
  const cache = path.join(data, "Cache-Polices");
  await fs.mkdir(cache, { recursive: true });
  const configuration = path.join(
    cache,
    "fonts-" +
      createHash("sha256").update(base).digest("hex").slice(0, 12) +
      ".conf",
  );
  const dirs = [kit];
  let inherited = "";
  if (process.platform === "win32") {
    if (process.env.SystemRoot)
      dirs.push(path.join(process.env.SystemRoot, "Fonts"));
    if (process.env.LOCALAPPDATA)
      dirs.push(
        path.join(process.env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts"),
      );
  } else {
    const system = process.env.FONTCONFIG_FILE || "/etc/fonts/fonts.conf";
    inherited =
      '<include ignore_missing="yes">' + xmlPath(system) + "</include>";
  }
  const document =
    '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd"><fontconfig>' +
    dirs.map((dir) => "<dir>" + xmlPath(dir) + "</dir>").join("") +
    "<cachedir>" +
    xmlPath(cache) +
    "</cachedir>" +
    inherited +
    "</fontconfig>";
  await atomic(configuration, document);
  return { FONTCONFIG_FILE: configuration, FONTCONFIG_PATH: cache };
}
