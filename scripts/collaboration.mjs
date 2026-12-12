import { createRoom } from "../studio/vendor/room.mjs";
import { fileURLToPath } from "node:url";
if (!process.argv[2])
  throw Error("Usage : npm run partager -- chemin/main.tex");
const room = await createRoom(
  process.argv[2],
  fileURLToPath(new URL("../frontend/dist/", import.meta.url)),
  1431,
);
console.log("Ouvrez ce lien dans deux fenêtres : " + room.url);
for (const sig of ["SIGINT", "SIGTERM"])
  process.once(sig, async () => {
    await room.close();
    process.exit();
  });
