import "reflect-metadata";
import { loadServerConfig } from "@retro-social/config";
import { createLogger } from "@retro-social/logger";
import { createConfiguredApiApp } from "./bootstrap.js";

async function bootstrap() {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "api",
    env: config.public.appEnv,
    level: config.logLevel,
  });

  const app = await createConfiguredApiApp(config);

  // Railway injects PORT; local/compose may set API_PORT. Prefer PORT when present.
  const port = Number(process.env.PORT ?? process.env.API_PORT ?? "3001");
  // Defaults to loopback. Containers set API_HOST=0.0.0.0 so the published port is reachable;
  // the container runtime (compose/Railway) is then responsible for restricting host exposure.
  const host = process.env.API_HOST?.trim() || "127.0.0.1";
  await app.listen(port, host);
  logger.info("api_started", { port, bind: host });
}

bootstrap().catch((err: unknown) => {
  console.error(
    JSON.stringify({
      severity: "error",
      service: "api",
      message: "api_bootstrap_failed",
      error: err instanceof Error ? err.message : "unknown",
    }),
  );
  process.exit(1);
});
