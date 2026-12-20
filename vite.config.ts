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
      transformIndexHtml() {
        const { days } = JSON.parse(
          readFileSync("public/replay/dashboard.json", "utf8"),
        );
        return [
          {
            tag: "link",
            attrs: {
              rel: "preload",
              as: "fetch",
              crossorigin: "anonymous",
              href: "/replay/" + days.at(-1).date + ".json",
            },
            injectTo: "head-prepend" as const,
          },
        ];
      },
      configureServer: station,
      configurePreviewServer: station,
    },
  ],
});
