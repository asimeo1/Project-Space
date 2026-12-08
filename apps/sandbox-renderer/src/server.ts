import { createServer } from "node:http";
import { createLogger } from "@retro-social/logger";

/**
 * Phase 1A bootstrap only.
 * Sandbox security is NOT implemented. Do not render arbitrary user HTML/CSS.
 * Must not import auth secrets, privileged DB clients, or admin services.
 */
const port = Number(process.env.SANDBOX_PORT ?? "3005");
const logger = createLogger({
  service: "sandbox-renderer",
  env: process.env.APP_ENV ?? "local",
  level: "info",
});

const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(
      JSON.stringify({
        status: "ok",
        service: "sandbox-renderer",
        securityImplemented: false,
        phase: "1A-bootstrap-only",
      }),
    );
    return;
  }

  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Sandbox (incomplete)</title></head>
<body>
  <h1>Sandbox renderer — incomplete</h1>
  <p>Phase 1A bootstrap only. User-generated HTML/CSS is not rendered. Full isolation is Phase 4.</p>
  <p>Use hostname <code>sandbox.project-space.local</code> for cookie-isolation testing — ports alone are insufficient.</p>
</body>
</html>`);
});

server.listen(port, "127.0.0.1", () => {
  logger.info("sandbox_started", {
    port,
    securityImplemented: false,
  });
});

process.on("SIGTERM", () => server.close());
process.on("SIGINT", () => server.close());
