import { DynamicModule, Inject, Module, OnModuleDestroy, Optional } from "@nestjs/common";
import Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";
import { createDb, type DbHandle } from "@retro-social/db/client";
import { APP_CONFIG } from "../tokens.js";
import {
  AUTH_AGE_ASSURANCE_PROVIDER,
  AUTH_ANTIBOT_PROVIDER,
  AUTH_BREACHED_PASSWORD_CHECKER,
  AUTH_COOKIE_SERVICE,
  AUTH_CSRF_SERVICE,
  AUTH_DB_HANDLE,
  AUTH_EMAIL_PROVIDER,
  AUTH_MFA_EVALUATOR,
  AUTH_PASSWORD_SERVICE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_REDIS_CLIENT,
  AUTH_TOKEN_SERVICE,
} from "./auth.tokens.js";
import { PasswordService } from "./password.service.js";
import { TokenService } from "./token.service.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import { AuthRateLimitService } from "./rate-limit.service.js";
import { createAntiBotProvider } from "./providers/antibot.provider.js";
import { createEmailDeliveryProvider } from "./providers/email.provider.js";
import {
  createAgeAssuranceProvider,
  createBreachedPasswordChecker,
  Phase1CNoopMfaEvaluator,
} from "./providers/security-boundaries.js";

/**
 * Phase 1C Stage 1C.1 Authentication Module:
 * Registers validated security primitives, rate-limiting foundation, and provider boundaries.
 * Intentionally exposes ZERO functional registration/login/recovery HTTP controllers in Stage 1C.1.
 */
@Module({})
export class AuthModule implements OnModuleDestroy {
  constructor(
    @Optional() @Inject(AUTH_REDIS_CLIENT) private readonly redis?: Redis,
    @Optional() @Inject(AUTH_DB_HANDLE) private readonly dbHandle?: DbHandle,
  ) {}

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      this.redis.disconnect();
    }
    if (this.dbHandle) {
      await this.dbHandle.close().catch(() => {});
    }
  }

  static forRoot(config: ServerConfig): DynamicModule {
    const redis = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 3_000,
    });
    // Prevent unhandled 'error' event crashes when Redis is intentionally offline (fail-closed tests).
    redis.on("error", () => {});

    const dbHandle = createDb({
      connectionString: config.databaseUrl,
      max: 8,
      applicationName: "project-space-api",
    });

    const passwordService = new PasswordService(config.auth.argon2);
    const tokenService = new TokenService();
    const cookieService = new CookieService(config);
    const csrfService = new CsrfService(config.sessionSecret);
    const rateLimitService = new AuthRateLimitService(redis, config.rateLimits);
    const antiBotProvider = createAntiBotProvider(config.public.appEnv, config.auth.antiBot);
    const emailProvider = createEmailDeliveryProvider(config.public.appEnv, config.auth.email);
    const breachedPasswordChecker = createBreachedPasswordChecker(config.auth.breachedPassword);
    const ageAssuranceProvider = createAgeAssuranceProvider(
      config.public.appEnv,
      config.auth.ageAssurance,
    );
    const mfaEvaluator = new Phase1CNoopMfaEvaluator();

    return {
      module: AuthModule,
      controllers: [],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: AUTH_REDIS_CLIENT, useValue: redis },
        { provide: AUTH_DB_HANDLE, useValue: dbHandle },
        { provide: AUTH_PASSWORD_SERVICE, useValue: passwordService },
        { provide: AUTH_TOKEN_SERVICE, useValue: tokenService },
        { provide: AUTH_COOKIE_SERVICE, useValue: cookieService },
        { provide: AUTH_CSRF_SERVICE, useValue: csrfService },
        { provide: AUTH_RATE_LIMIT_SERVICE, useValue: rateLimitService },
        { provide: AUTH_ANTIBOT_PROVIDER, useValue: antiBotProvider },
        { provide: AUTH_EMAIL_PROVIDER, useValue: emailProvider },
        { provide: AUTH_BREACHED_PASSWORD_CHECKER, useValue: breachedPasswordChecker },
        { provide: AUTH_AGE_ASSURANCE_PROVIDER, useValue: ageAssuranceProvider },
        { provide: AUTH_MFA_EVALUATOR, useValue: mfaEvaluator },
      ],
      exports: [
        AUTH_REDIS_CLIENT,
        AUTH_DB_HANDLE,
        AUTH_PASSWORD_SERVICE,
        AUTH_TOKEN_SERVICE,
        AUTH_COOKIE_SERVICE,
        AUTH_CSRF_SERVICE,
        AUTH_RATE_LIMIT_SERVICE,
        AUTH_ANTIBOT_PROVIDER,
        AUTH_EMAIL_PROVIDER,
        AUTH_BREACHED_PASSWORD_CHECKER,
        AUTH_AGE_ASSURANCE_PROVIDER,
        AUTH_MFA_EVALUATOR,
      ],
    };
  }
}
