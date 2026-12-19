// The Git checkout needs only this public, aggregate archive.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gunzipSync } from "node:zlib";
mkdirSync("public/replay", { recursive: true });
for (const [key, value] of Object.entries(
  JSON.parse(gunzipSync(readFileSync("public/forecasts.json.gz"))),
)) {
  if (!/^(index|scores|\d{4}-\d\d-\d\d)$/.test(key)) throw Error(key);
  writeFileSync("public/replay/" + key + ".json", JSON.stringify(value));
}
