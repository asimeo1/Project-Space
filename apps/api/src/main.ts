import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { loadServerConfig } from "@retro-social/config";
import { createLogger } from "@retro-social/logger";
import { RequestIdMiddleware } from "./request-id.middleware.js";

async function bootstrap() {
  const config = loadServerConfig();
  const logger = createLogger({
    service: "api",
    env: config.public.appEnv,
    level: config.logLevel,
  });

  const app = await NestFactory.create(AppModule.forRoot(config), {
    logger: false,
  });

  app.setGlobalPrefix("v1");
  app.use(new RequestIdMiddleware().use.bind(new RequestIdMiddleware()));

  if (config.trustedProxyHops > 0) {
    const httpAdapter = app.getHttpAdapter();
    const instance = httpAdapter.getInstance() as { set?: (k: string, v: unknown) => void };
    instance.set?.("trust proxy", config.trustedProxyHops);
  }

  app.enableCors({
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    credentials: true,
  });

  app.enableShutdownHooks();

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
