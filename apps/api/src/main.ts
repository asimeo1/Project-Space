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

  const port = Number(process.env.API_PORT ?? "3001");
  await app.listen(port, "127.0.0.1");
  logger.info("api_started", { port, bind: "127.0.0.1" });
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
