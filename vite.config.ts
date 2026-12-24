import { existsSync, readFileSync } from "node:fs";
import { defineConfig, type ViteDevServer, type PreviewServer } from "vite";
function station(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/live", (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url?.split("?")[1] === "hybrid") {
      res.end(
        existsSync("state/hybrid.json")
          ? readFileSync("state/hybrid.json")
          : '{"version":"quiet-neural-v1","first":"2026-12-21","last":"2027-03-20","asOf":null,"settled":0}',
      );
      return;
    }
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
      configureServer(server) {
        station(server);
        // The dev server answers folder URLs with the homepage, so point the
        // generated pages at their files.
        server.middlewares.use((req, _res, next) => {
          const path = req.url!.split("?")[0];
          if (/^\/(n|wrapped)\/([\w-]+\/)?$/.test(path)) req.url = path + "index.html";
          next();
        });
      },
      configurePreviewServer: station,
    },
  ],
});
