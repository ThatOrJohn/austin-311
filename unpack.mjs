import { execFileSync } from "node:child_process";
if (process.env.VERCEL_ENV === "production") {
  execFileSync("bash", ["-ec", `
    if ! command -v uv >/dev/null; then
      python3 -m pip install --target /tmp/forecast-tools uv
      export PATH="/tmp/forecast-tools/bin:$PATH"
    fi
    VERCEL=1 uv run --no-project --python 3.12 --with-requirements requirements.txt python backfill.py
  `], { stdio: "inherit" });
}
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
