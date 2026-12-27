import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/server/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "world-guesser",
    compatibilityDate: "2026-12-17",
    entrypoint,
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    exports: { Room: exports.durableObject({ storage: "sqlite" }) },
    env: { ROOMS: bindings.durableObject({ worker: "world-guesser", exportName: "Room" }) },
  },
});
