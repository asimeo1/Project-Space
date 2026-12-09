import {
  DynamicModule,
  Inject,
  Module,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from "@nestjs/common";
import Redis from "ioredis";
import type { ServerConfig } from "@retro-social/config";
import { createDb, type DbHandle } from "@retro-social/db/client";
import { APP_CONFIG } from "../tokens.js";
import {
  AUTH_ACCOUNT_SECURITY_SERVICE,
  AUTH_AGE_ASSURANCE_PROVIDER,
  AUTH_ANTIBOT_PROVIDER,
  AUTH_BREACHED_PASSWORD_CHECKER,
  AUTH_COOKIE_SERVICE,
  AUTH_CSRF_SERVICE,
  AUTH_DB_HANDLE,
  AUTH_ELIGIBILITY_SERVICE,
  AUTH_EMAIL_PROVIDER,
  AUTH_EMAIL_VERIFICATION_SERVICE,
  AUTH_LOGIN_SERVICE,
  AUTH_MFA_EVALUATOR,
  AUTH_PASSWORD_RECOVERY_SERVICE,
  AUTH_PASSWORD_SERVICE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_REDIS_CLIENT,
  AUTH_REGISTRATION_SERVICE,
  AUTH_SESSION_SERVICE,
  AUTH_TOKEN_SERVICE,
} from "./auth.tokens.js";
import { AccountEligibilityService } from "./account-eligibility.service.js";
import { AccountSecurityService } from "./account-security.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthCsrfGuard, AuthRateLimitGuard, AuthSessionGuard } from "./auth.http.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { LoginService } from "./login.service.js";
import { PasswordRecoveryService } from "./password-recovery.service.js";
import { PasswordService } from "./password.service.js";
import { createAntiBotProvider } from "./providers/antibot.provider.js";
import { createEmailDeliveryProvider } from "./providers/email.provider.js";
import {
  createAgeAssuranceProvider,
  createBreachedPasswordChecker,
  Phase1CMfaBoundaryEvaluator,
} from "./providers/security-boundaries.js";
import { AuthRateLimitService } from "./rate-limit.service.js";
import { RegistrationService } from "./registration.service.js";
import { SessionService } from "./session.service.js";
import { TokenService } from "./token.service.js";

const AUTH_OWNS_DB_HANDLE = Symbol("AUTH_OWNS_DB_HANDLE");

/**
 * Phase 1C Stage 1C.2 Authentication Module:
 * Registers security primitives, centralised account eligibility, persistent PostgreSQL sessions,
 * registration, login, HTTP security guards, and Stage 1C.2 authentication endpoints.
 *
 * Reuses the shared `AppModule` `DbHandle` when supplied so the API maintains strictly ONE
 * PostgreSQL pool with verified TLS, `search_path=app,pg_catalog`, and bounded connections.
 */
@Module({})
export class AuthModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Optional() @Inject(AUTH_REDIS_CLIENT) private readonly redis?: Redis,
    @Optional() @Inject(AUTH_DB_HANDLE) private readonly dbHandle?: DbHandle,
    @Optional() @Inject(AUTH_OWNS_DB_HANDLE) private readonly ownsDbHandle?: boolean,
    @Optional() @Inject(AUTH_PASSWORD_SERVICE) private readonly passwordService?: PasswordService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.passwordService) {
      // Pre-warm dummy Argon2id hash during startup; failures do not poison future lazy retries.
      await this.passwordService.warmUpDummyHash().catch(() => {});
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      this.redis.disconnect();
    }
    if (this.ownsDbHandle && this.dbHandle) {
      await this.dbHandle.close().catch(() => {});
    }
  }

  static forRoot(config: ServerConfig, sharedDbHandle?: DbHandle): DynamicModule {
    const redis = new Redis(config.redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      connectTimeout: 2_000,
      commandTimeout: 2_000,
    });
    // Prevent unhandled 'error' event crashes when Redis is intentionally offline (fail-closed tests).
    redis.on("error", () => {});

    const ownsDbHandle = !sharedDbHandle;
    const dbHandle =
      sharedDbHandle ??
      createDb({
        connectionString: config.databaseUrl,
        max: 8,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        applicationName: "project-space-api",
        tls:
          config.databaseSslCa || config.databaseSslCaPath
            ? { ca: config.databaseSslCa, caPath: config.databaseSslCaPath }
            : undefined,
      });

    const passwordService = new PasswordService(config.auth.argon2);
    const tokenService = new TokenService();
    const cookieService = new CookieService(config);
    const csrfService = new CsrfService(config.sessionSecret);
    const rateLimitService = new AuthRateLimitService(
      redis,
      config.rateLimits,
      config.rateLimitKeySecret,
    );
    const antiBotProvider = createAntiBotProvider(config.public.appEnv, config.auth.antiBot);
    const emailProvider = createEmailDeliveryProvider(config.public.appEnv, config.auth.email);
    const breachedPasswordChecker = createBreachedPasswordChecker(config.auth.breachedPassword);
    const ageAssuranceProvider = createAgeAssuranceProvider(
      config.public.appEnv,
      config.auth.ageAssurance,
    );
    const mfaEvaluator = new Phase1CMfaBoundaryEvaluator();
    const eligibilityService = new AccountEligibilityService(mfaEvaluator);
    const sessionService = new SessionService(dbHandle, tokenService, eligibilityService, config);
    const registrationService = new RegistrationService(
      dbHandle,
      config,
      passwordService,
      tokenService,
      rateLimitService,
      antiBotProvider,
      breachedPasswordChecker,
      ageAssuranceProvider,
    );
    const loginService = new LoginService(
      dbHandle,
      config,
      passwordService,
      rateLimitService,
      antiBotProvider,
      eligibilityService,
      sessionService,
      csrfService,
    );
    const emailVerificationService = new EmailVerificationService(
      dbHandle,
      config,
      tokenService,
      rateLimitService,
      antiBotProvider,
    );
    const passwordRecoveryService = new PasswordRecoveryService(
      dbHandle,
      config,
      passwordService,
      tokenService,
      rateLimitService,
      antiBotProvider,
      breachedPasswordChecker,
    );
    const accountSecurityService = new AccountSecurityService(
      dbHandle,
      config,
      passwordService,
      tokenService,
      sessionService,
      csrfService,
      rateLimitService,
      breachedPasswordChecker,
    );

    return {
      module: AuthModule,
      controllers: [AuthController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: AUTH_REDIS_CLIENT, useValue: redis },
        { provide: AUTH_DB_HANDLE, useValue: dbHandle },
        { provide: AUTH_OWNS_DB_HANDLE, useValue: ownsDbHandle },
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
        { provide: AUTH_ELIGIBILITY_SERVICE, useValue: eligibilityService },
        { provide: AUTH_SESSION_SERVICE, useValue: sessionService },
        { provide: AUTH_REGISTRATION_SERVICE, useValue: registrationService },
        { provide: AUTH_LOGIN_SERVICE, useValue: loginService },
        { provide: AUTH_EMAIL_VERIFICATION_SERVICE, useValue: emailVerificationService },
        { provide: AUTH_PASSWORD_RECOVERY_SERVICE, useValue: passwordRecoveryService },
        { provide: AUTH_ACCOUNT_SECURITY_SERVICE, useValue: accountSecurityService },
        AuthSessionGuard,
        AuthCsrfGuard,
        AuthRateLimitGuard,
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
        AUTH_ELIGIBILITY_SERVICE,
        AUTH_SESSION_SERVICE,
        AUTH_REGISTRATION_SERVICE,
        AUTH_LOGIN_SERVICE,
        AUTH_EMAIL_VERIFICATION_SERVICE,
        AUTH_PASSWORD_RECOVERY_SERVICE,
        AUTH_ACCOUNT_SECURITY_SERVICE,
      ],
    };
  }
}
