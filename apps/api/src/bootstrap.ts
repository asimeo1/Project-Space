import type { INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { IoAdapter } from "@nestjs/platform-socket.io";
import type { ServerConfig } from "@retro-social/config";
import { AppModule } from "./app.module.js";
import {
  AuthHttpExceptionFilter,
  createAuthBodyLimitAndHeadersMiddleware,
} from "./auth/auth.http.js";
import { RequestIdMiddleware } from "./request-id.middleware.js";
import { createStagingAccessMiddleware } from "./staging/access.middleware.js";

/**
 * Shared HTTP security configuration applied identically in production bootstrap (`main.ts`)
 * and real HTTP integration tests so guards, body-size limits, headers, and exception filters
 * never drift between test and runtime environments.
 */
export function configureApiApp(app: INestApplication, config: ServerConfig): void {
  const httpAdapter = app.getHttpAdapter();
  const instance = httpAdapter.getInstance() as {
    set?: (k: string, v: unknown) => void;
    disable?: (k: string) => void;
  };
  instance.disable?.("x-powered-by");

  if (config.trustedProxyHops > 0) {
    instance.set?.("trust proxy", config.trustedProxyHops);
  }

  app.setGlobalPrefix("v1");

  const requestIdMiddleware = new RequestIdMiddleware();
  app.use(requestIdMiddleware.use.bind(requestIdMiddleware));
  app.use(createStagingAccessMiddleware(config));
  app.use(createAuthBodyLimitAndHeadersMiddleware());

  app.useGlobalFilters(new AuthHttpExceptionFilter());

  app.enableCors({
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    credentials: true,
  });

  app.useWebSocketAdapter(new IoAdapter(app));

  app.enableShutdownHooks();
}

export async function createConfiguredApiApp(config: ServerConfig): Promise<INestApplication> {
  // Disable Express default 100 KiB bodyParser so our pre-parse 16 KiB auth cap runs FIRST.
  const app = await NestFactory.create(AppModule.forRoot(config), {
    logger: false,
    bodyParser: false,
  });
  configureApiApp(app, config);
  return app;
}
