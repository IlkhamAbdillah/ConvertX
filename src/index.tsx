import { mkdirSync, rmSync } from "node:fs";

import { html } from "@elysiajs/html";
import { staticPlugin } from "@elysiajs/static";
import { Elysia } from "elysia";

import { configApi } from "./api/config";
import { convertApi } from "./api/convert";
import { downloadApi } from "./api/download";
import { filesApi } from "./api/files";
import { jobsApi } from "./api/jobs";
import { CONVERT_OUTPUT_DIR, DOWNLOAD_OUTPUT_DIR, WORK_DIR } from "./helpers/env";
import "./helpers/printVersions";
import { download } from "./pages/download";
import { healthcheck } from "./pages/healthcheck";
import { root } from "./pages/root";
import { workspace } from "./pages/workspace";

// Anything left in the work dir belongs to a job that was interrupted by a restart.
rmSync(WORK_DIR, { recursive: true, force: true });
for (const dir of [WORK_DIR, CONVERT_OUTPUT_DIR, DOWNLOAD_OUTPUT_DIR]) {
  mkdirSync(dir, { recursive: true });
}

const app = new Elysia({
  serve: {
    maxRequestBodySize: Number.MAX_SAFE_INTEGER,
  },
})
  .use(html())
  .use(
    await staticPlugin({
      assets: "public",
      prefix: "",
    }),
  )
  .use(root)
  .use(workspace)
  .use(download)
  .use(filesApi())
  .use(configApi)
  .use(convertApi)
  .use(downloadApi)
  .use(jobsApi)
  .use(healthcheck)
  .onError(({ error, code, request }) => {
    if (code === "NOT_FOUND") {
      console.warn(`404: ${request.method} ${new URL(request.url).pathname}`);
      return;
    }
    console.error(error);
  });

if (process.env.NODE_ENV !== "production") {
  await import("./helpers/tailwind").then(async ({ generateTailwind }) => {
    const result = await generateTailwind();

    app.get("/generated.css", ({ set }) => {
      set.headers["content-type"] = "text/css";
      return result;
    });
  });
}

// BIND_ADDRESS=127.0.0.1 keeps the server off the network when the container shares the host's
// network (compose.yaml: network_mode host, needed to reach Ollama on Windows' localhost)
app.listen({
  hostname: process.env.BIND_ADDRESS || "0.0.0.0",
  port: Number(process.env.PORT) || 3000,
});

const host = app.server?.hostname ?? "localhost";
const port = app.server?.port ?? (process.env.PORT || 3000);
console.log(`🦊 Elysia is running at http://${host}:${port}`);
console.log(`Convert output:  ${CONVERT_OUTPUT_DIR}`);
console.log(`Download output: ${DOWNLOAD_OUTPUT_DIR}`);

let isShuttingDown = false;
const handleShutdown = async () => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  try {
    await app.stop(true);
    process.exit(0);
  } catch (error) {
    console.error("Error during graceful shutdown:", error);
    process.exit(1);
  }
};

process.on("SIGINT", handleShutdown);
process.on("SIGTERM", handleShutdown);
