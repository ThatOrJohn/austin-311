import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type ViteDevServer, type PreviewServer } from "vite";
function station(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/live", (_, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(
      existsSync("state/public.json")
        ? readFileSync("state/public.json")
        : '{"days":[],"scores":[]}',
    );
  });
}
export default defineConfig({
  plugins: [
    {
      name: "local-station",
      configureServer: station,
      configurePreviewServer: station,
    },
  ],
});
