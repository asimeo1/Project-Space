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
  AUTH_MFA_KEY_PROVIDER,
  AUTH_MFA_SERVICE,
  AUTH_PASSWORD_RECOVERY_SERVICE,
  AUTH_PASSWORD_SERVICE,
  AUTH_RATE_LIMIT_SERVICE,
  AUTH_RBAC_SERVICE,
  AUTH_REDIS_CLIENT,
  AUTH_REGISTRATION_SERVICE,
  AUTH_SESSION_SERVICE,
  AUTH_TOKEN_SERVICE,
  RESEND_WEBHOOK_SERVICE,
} from "./auth.tokens.js";
import { AccountEligibilityService } from "./account-eligibility.service.js";
import { AccountSecurityService } from "./account-security.service.js";
import { AuthController } from "./auth.controller.js";
import {
  AuthCsrfGuard,
  AuthRateLimitGuard,
  AuthSessionGuard,
  OptionalAuthSessionGuard,
} from "./auth.http.js";
import { CookieService } from "./cookie.service.js";
import { CsrfService } from "./csrf.service.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { LoginService } from "./login.service.js";
import { createMfaEncryptionKeyProvider } from "./mfa-key-provider.js";
import { MfaService } from "./mfa.service.js";
import { PasswordRecoveryService } from "./password-recovery.service.js";
import { AdminController } from "../admin/admin.controller.js";
import { AdminPortalService } from "../admin/admin.service.js";
import { S3MediaStorageClient } from "@retro-social/moderation";
import { MediaController } from "../moderation/media.controller.js";
import { MediaQuarantineService } from "../moderation/media-quarantine.service.js";
import {
  ModerationAdminController,
  ModerationGatewayController,
} from "../moderation/moderation.controller.js";
import { ModerationGatewayService } from "../moderation/moderation-gateway.service.js";
import { ModerationPolicyService } from "../moderation/moderation-policy.service.js";
import {
  MEDIA_QUARANTINE_SERVICE,
  MEDIA_STORAGE_CLIENT,
  MODERATION_GATEWAY_SERVICE,
  MODERATION_POLICY_SERVICE,
} from "../moderation/moderation.tokens.js";
import { RbacController } from "../rbac/rbac.controller.js";
import { RbacPermissionGuard } from "../rbac/rbac.guard.js";
import { RbacService } from "../rbac/rbac.service.js";
import { AbuseSignalsService } from "../safety/abuse-signals.service.js";
import { AccountEnforcementService } from "../safety/account-enforcement.service.js";
import { AppealsController } from "../safety/appeals.controller.js";
import { AppealsService } from "../safety/appeals.service.js";
import { ModerationCaseService } from "../safety/moderation-case.service.js";
import {
  ADMIN_PORTAL_SERVICE,
  SAFETY_ABUSE_SIGNALS_SERVICE,
  SAFETY_ACCOUNT_ENFORCEMENT_SERVICE,
  SAFETY_APPEALS_SERVICE,
  SAFETY_MODERATION_CASE_SERVICE,
} from "../safety/safety.tokens.js";
import { PasswordService } from "./password.service.js";
import { DiscoveryService } from "../profiles/discovery.service.js";
import { ProfileService } from "../profiles/profile.service.js";
import { ProfileVisibilityPolicyService } from "../profiles/profile-visibility.service.js";
import { ProfilesController } from "../profiles/profiles.controller.js";
import {
  DISCOVERY_SERVICE,
  PROFILE_SERVICE,
  PROFILE_VISIBILITY_POLICY_SERVICE,
  SOCIAL_GRAPH_SERVICE,
  USER_REPORT_SERVICE,
} from "../profiles/profiles.tokens.js";
import { SocialController } from "../profiles/social.controller.js";
import { SocialGraphService } from "../profiles/social-graph.service.js";
import { UserReportService } from "../profiles/user-report.service.js";
import { StudioAssetsPublicController } from "../studio/studio-assets-public.controller.js";
import { StudioAssetsService } from "../studio/studio-assets.service.js";
import { StudioController } from "../studio/studio.controller.js";
import { StudioInternalController } from "../studio/studio-internal.controller.js";
import { StudioService } from "../studio/studio.service.js";
import { STUDIO_ASSETS_SERVICE, STUDIO_SERVICE } from "../studio/studio.tokens.js";
import { AdminAssetsController } from "../layouts/admin-assets.controller.js";
import { AdminCreativeService } from "../layouts/admin-creative.service.js";
import { AdminLayoutsController } from "../layouts/admin-layouts.controller.js";
import { CommunityLayoutsController } from "../layouts/community-layouts.controller.js";
import { CommunityLayoutsService } from "../layouts/community-layouts.service.js";
import {
  ADMIN_CREATIVE_SERVICE,
  COMMUNITY_LAYOUTS_SERVICE,
  SECURITY_REVOCATION_SERVICE,
} from "../layouts/layouts.tokens.js";
import { SecurityRevocationService } from "../layouts/security-revocation.service.js";
import { BlogsController } from "../social/blogs.controller.js";
import { BlogsService } from "../social/blogs.service.js";
import { BulletinsNotificationsController } from "../social/bulletins-notifications.controller.js";
import { BulletinsNotificationsService } from "../social/bulletins-notifications.service.js";
import { AchievementsService } from "../progression/achievements.service.js";
import { LeaderboardsService } from "../progression/leaderboards.service.js";
import { ProgressionAdminController } from "../progression/progression-admin.controller.js";
import { ProgressionAdminService } from "../progression/progression-admin.service.js";
import { ProgressionController } from "../progression/progression.controller.js";
import { ProgressionLedgerService } from "../progression/progression-ledger.service.js";
import {
  ACHIEVEMENTS_SERVICE,
  LEADERBOARDS_SERVICE,
  PROGRESSION_ADMIN_SERVICE,
  PROGRESSION_LEDGER_SERVICE,
  TRUST_ELIGIBILITY_SERVICE,
} from "../progression/progression.tokens.js";
import { TrustEligibilityService } from "../progression/trust-eligibility.service.js";
import { LocalCdnPurgeAdapter } from "../themes/cdn-purge.adapter.js";
import { ThemeAdminService } from "../themes/theme-admin.service.js";
import { ThemeEngineService } from "../themes/theme-engine.service.js";
import { ThemesAdminController } from "../themes/themes-admin.controller.js";
import { ThemesController } from "../themes/themes.controller.js";
import { PortfolioController } from "../portfolios/portfolio.controller.js";
import { PortfolioService } from "../portfolios/portfolio.service.js";
import { createMediaTranscodeAdapter } from "../portfolios/media-transcode.adapter.js";
import { MEDIA_TRANSCODE_ADAPTER, PORTFOLIO_SERVICE } from "../portfolios/portfolio.tokens.js";
import { seedPhase10Catalogue } from "@retro-social/db";
import { CryptoPaymentAdapterService } from "../payments/crypto/crypto-payment.adapter.js";
import { MembershipEntitlementAndSupporterService } from "../payments/entitlements-supporters.service.js";
import { AnalyticsController } from "../admin/phase11/analytics.controller.js";
import { AnalyticsService } from "../admin/phase11/analytics.service.js";
import { CreatorsController } from "../admin/phase11/creators.controller.js";
import { CreatorsService } from "../admin/phase11/creators.service.js";
import { CriticalIncidentsController } from "../admin/phase11/critical-incidents.controller.js";
import { CriticalIncidentsService } from "../admin/phase11/critical-incidents.service.js";
import { FilterFalsePositiveController } from "../admin/phase11/filter-false-positive.controller.js";
import { FilterFalsePositiveService } from "../admin/phase11/filter-false-positive.service.js";
import { NotificationsAdminController } from "../admin/phase11/notifications-admin.controller.js";
import { NotificationsAdminService } from "../admin/phase11/notifications-admin.service.js";
import {
  ANALYTICS_SERVICE,
  CREATORS_SERVICE,
  CRITICAL_INCIDENTS_SERVICE,
  FILTER_FALSE_POSITIVE_SERVICE,
  NOTIFICATIONS_ADMIN_SERVICE,
  PLATFORM_CONFIG_SERVICE,
  SEO_ADMIN_SERVICE,
  STAFF_INVITES_SERVICE,
} from "../admin/phase11/phase11.tokens.js";
import { PlatformConfigController } from "../admin/phase11/platform-config.controller.js";
import { PlatformConfigService } from "../admin/phase11/platform-config.service.js";
import { SeoAdminController } from "../admin/phase11/seo-admin.controller.js";
import { SeoAdminService } from "../admin/phase11/seo-admin.service.js";
import {
  StaffInviteAcceptController,
  StaffInvitesController,
} from "../admin/phase11/staff-invites.controller.js";
import { StaffInvitesService } from "../admin/phase11/staff-invites.service.js";
import { CentralLogsController } from "../admin/phase12/central-logs.controller.js";
import { CentralLogsService } from "../admin/phase12/central-logs.service.js";
import { InfrastructureController } from "../admin/phase12/infrastructure.controller.js";
import { InfrastructureService } from "../admin/phase12/infrastructure.service.js";
import { MaintenanceController } from "../admin/phase12/maintenance.controller.js";
import { MaintenanceService } from "../admin/phase12/maintenance.service.js";
import { MaintenanceEnforcementGuard, MaintenanceGate } from "../admin/phase12/maintenance-gate.js";
import {
  CENTRAL_LOGS_SERVICE,
  INFRASTRUCTURE_SERVICE,
  MAINTENANCE_GATE,
  MAINTENANCE_SERVICE,
  READINESS_SERVICE,
} from "../admin/phase12/phase12.tokens.js";
import {
  LAUNCH_INVITES_SERVICE,
  LaunchInvitesAdminController,
} from "../admin/phase13/launch-invites-admin.controller.js";
import { LaunchInvitesService } from "./launch-invites.service.js";
import { ResendWebhookController } from "./resend-webhook.controller.js";
import { ResendWebhookService } from "./resend-webhook.service.js";
import { ReadinessController } from "../admin/phase12/readiness.controller.js";
import { ReadinessService } from "../admin/phase12/readiness.service.js";
import { FinanceAdminController } from "../payments/finance-admin.controller.js";
import { FinanceAdminService } from "../payments/finance-admin.service.js";
import { FinancialLedgerService } from "../payments/financial-ledger.service.js";
import { PaymentOrchestratorService } from "../payments/payment-orchestrator.service.js";
import {
  PaymentSecurityService,
  PaymentVerificationService,
} from "../payments/payment-verification.service.js";
import { PaymentsController } from "../payments/payments.controller.js";
import {
  FINANCE_ADMIN_SERVICE,
  PAYMENT_CRYPTO_ADAPTER,
  PAYMENT_ENTITLEMENT_SERVICE,
  PAYMENT_FIAT_ADAPTERS,
  PAYMENT_LEDGER_SERVICE,
  PAYMENT_ORCHESTRATOR_SERVICE,
  PAYMENT_SECURITY_SERVICE,
  PAYMENT_VERIFICATION_SERVICE,
} from "../payments/payments.tokens.js";
import {
  PayPalPaymentAdapter,
  StripePaymentAdapter,
} from "../payments/providers/fiat-providers.adapter.js";
import {
  THEME_ADMIN_SERVICE,
  THEME_CDN_PURGE_ADAPTER,
  THEME_ENGINE_SERVICE,
} from "../themes/themes.tokens.js";
import { ContentVisibilityPolicyService } from "../social/content-visibility.service.js";
import { RemovalPropagationService } from "../social/removal-propagation.service.js";
import { SocialAdminController } from "../social/social-admin.controller.js";
import { SocialAdminService } from "../social/social-admin.service.js";
import { ForumsController } from "../forums/forums.controller.js";
import { ForumsService } from "../forums/forums.service.js";
import { ForumAdminController } from "../forums/forum-admin.controller.js";
import { ForumAdminService } from "../forums/forum-admin.service.js";
import { FORUMS_SERVICE, FORUM_ADMIN_SERVICE } from "../forums/forums.tokens.js";
import {
  ConversationsController,
  PrivateMailController,
  RealtimeTicketController,
} from "../messaging/messaging.controller.js";
import { MessagingAdminController } from "../messaging/messaging-admin.controller.js";
import { MessagingAdminService } from "../messaging/messaging-admin.service.js";
import { MessagingPolicyService } from "../messaging/messaging-policy.service.js";
import { MessagingService } from "../messaging/messaging.service.js";
import { RealtimeBusService } from "../messaging/realtime-bus.service.js";
import { RealtimeGateway } from "../messaging/realtime.gateway.js";
import {
  COMMUNITIES_ADMIN_SERVICE,
  COMMUNITIES_SERVICE,
  MESSAGING_ADMIN_SERVICE,
  MESSAGING_POLICY_SERVICE,
  MESSAGING_SERVICE,
  REALTIME_BUS_SERVICE,
  REALTIME_CONFIG,
} from "../messaging/messaging.tokens.js";
import { CommunitiesAdminController } from "../communities/communities-admin.controller.js";
import { CommunitiesAdminService } from "../communities/communities-admin.service.js";
import { CommunitiesController } from "../communities/communities.controller.js";
import { CommunitiesService } from "../communities/communities.service.js";
import { SocialFeedController } from "../social/social-feed.controller.js";
import { SocialFeedService } from "../social/social-feed.service.js";
import {
  BLOGS_SERVICE,
  BULLETINS_NOTIFICATIONS_SERVICE,
  CONTENT_VISIBILITY_POLICY_SERVICE,
  REMOVAL_PROPAGATION_SERVICE,
  SOCIAL_ADMIN_SERVICE,
  SOCIAL_FEED_SERVICE,
} from "../social/social.tokens.js";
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
    @Optional() @Inject(MEDIA_STORAGE_CLIENT) private readonly mediaStorage?: S3MediaStorageClient,
    @Optional() @Inject(APP_CONFIG) private readonly config?: ServerConfig,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.passwordService) {
      // Pre-warm dummy Argon2id hash during startup; failures do not poison future lazy retries.
      await this.passwordService.warmUpDummyHash().catch(() => {});
    }
    if (this.dbHandle && this.config) {
      const env =
        this.config.public.appEnv === "local" ||
        this.config.public.appEnv === "staging" ||
        this.config.public.appEnv === "production"
          ? this.config.public.appEnv
          : "local";
      await seedPhase10Catalogue(this.dbHandle.db, {
        environment: process.env.APP_ENV === "test" ? "test" : env,
      }).catch(() => {});
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.mediaStorage) {
      this.mediaStorage.close();
    }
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
    const mfaKeyProvider = createMfaEncryptionKeyProvider(config);
    const mfaService = new MfaService(
      dbHandle,
      config,
      tokenService,
      mfaKeyProvider,
      passwordService,
      rateLimitService,
      eligibilityService,
      sessionService,
      csrfService,
    );
    const rbacService = new RbacService(dbHandle, config);
    // Phase 12: restrictive-only request-path gate over app.platform_maintenance_state.
    const maintenanceGate = new MaintenanceGate(dbHandle, config.public.appEnv);
    const registrationService = new RegistrationService(
      dbHandle,
      config,
      passwordService,
      tokenService,
      rateLimitService,
      antiBotProvider,
      breachedPasswordChecker,
      ageAssuranceProvider,
      maintenanceGate,
    );
    const launchInvitesService = new LaunchInvitesService(dbHandle);
    const resendWebhookService = new ResendWebhookService(dbHandle);
    const loginService = new LoginService(
      dbHandle,
      config,
      passwordService,
      rateLimitService,
      antiBotProvider,
      eligibilityService,
      sessionService,
      csrfService,
      mfaService,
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
    const enforcementService = new AccountEnforcementService(dbHandle, config, rbacService);
    const moderationCaseService = new ModerationCaseService(dbHandle, rbacService);
    const appealsService = new AppealsService(
      dbHandle,
      config,
      passwordService,
      rateLimitService,
      sessionService,
      csrfService,
      rbacService,
      enforcementService,
    );
    const abuseSignalsService = new AbuseSignalsService(dbHandle, rbacService);
    const adminPortalService = new AdminPortalService(
      dbHandle,
      redis,
      config,
      mfaKeyProvider,
      rbacService,
      enforcementService,
    );
    const mediaStorageClient = new S3MediaStorageClient(config.s3);
    const moderationPolicyService = new ModerationPolicyService(dbHandle, config, rbacService);
    const mediaQuarantineService = new MediaQuarantineService(
      dbHandle,
      config,
      mediaStorageClient,
      moderationPolicyService,
      enforcementService,
      rbacService,
    );
    const moderationGatewayService = new ModerationGatewayService(
      dbHandle,
      config,
      moderationPolicyService,
      enforcementService,
      mediaQuarantineService,
      mediaStorageClient,
      rbacService,
    );
    const profileVisibilityPolicyService = new ProfileVisibilityPolicyService(dbHandle);
    const contentVisibilityPolicyService = new ContentVisibilityPolicyService(
      dbHandle,
      profileVisibilityPolicyService,
    );
    // Wire Phase 3 + Phase 6 parent-inherited visibility, blocking, and minor-protection evaluator into Phase 2 media access!
    mediaQuarantineService.setAccessPolicyEvaluator(
      contentVisibilityPolicyService.createUnifiedMediaAccessEvaluator(),
    );
    const removalPropagationService = new RemovalPropagationService(dbHandle);
    const socialFeedService = new SocialFeedService(
      dbHandle,
      config,
      contentVisibilityPolicyService,
      removalPropagationService,
      moderationGatewayService,
      enforcementService,
    );
    const blogsService = new BlogsService(
      dbHandle,
      config,
      contentVisibilityPolicyService,
      removalPropagationService,
      moderationGatewayService,
      enforcementService,
      rbacService,
    );
    const bulletinsNotificationsService = new BulletinsNotificationsService(
      dbHandle,
      config,
      contentVisibilityPolicyService,
      removalPropagationService,
      moderationGatewayService,
      enforcementService,
    );
    const socialAdminService = new SocialAdminService(
      dbHandle,
      rbacService,
      removalPropagationService,
    );
    const profileService = new ProfileService(
      dbHandle,
      profileVisibilityPolicyService,
      moderationGatewayService,
      mediaQuarantineService,
      enforcementService,
    );
    const socialGraphService = new SocialGraphService(
      dbHandle,
      profileVisibilityPolicyService,
      enforcementService,
    );
    const forumsService = new ForumsService(
      dbHandle,
      contentVisibilityPolicyService,
      removalPropagationService,
      moderationGatewayService,
      enforcementService,
      socialGraphService,
    );
    const forumAdminService = new ForumAdminService(
      dbHandle,
      rbacService,
      removalPropagationService,
    );
    const realtimeBusService = new RealtimeBusService(redis, config);
    const messagingPolicyService = new MessagingPolicyService(
      dbHandle,
      profileVisibilityPolicyService,
      enforcementService,
    );
    const messagingService = new MessagingService(
      dbHandle,
      config,
      messagingPolicyService,
      profileVisibilityPolicyService,
      moderationGatewayService,
      realtimeBusService,
    );
    const communitiesService = new CommunitiesService(
      dbHandle,
      config,
      messagingPolicyService,
      enforcementService,
      moderationGatewayService,
      realtimeBusService,
    );
    const messagingAdminService = new MessagingAdminService(
      dbHandle,
      config,
      rbacService,
      removalPropagationService,
    );
    const communitiesAdminService = new CommunitiesAdminService(
      dbHandle,
      rbacService,
      removalPropagationService,
    );

    // Wire Phase 8 live revocation & ContactPanel eligibility hooks
    sessionService.setSessionRevokedHook((evt) =>
      realtimeBusService.publishControl({
        type: "session.revoked",
        userId: evt.userId,
        sessionId: evt.sessionId,
        reason: evt.reason,
      }),
    );
    enforcementService.setUserEnforcedHook((evt) =>
      realtimeBusService.publishControl({
        type: "user.enforced",
        userId: evt.userId,
        reason: evt.reason,
      }),
    );
    socialGraphService.setUserBlockedHook((evt) =>
      realtimeBusService.publishControl({
        type: "user.blocked",
        blockerUserId: evt.blockerUserId,
        blockedUserId: evt.blockedUserId,
      }),
    );
    profileService.setContactEligibilityEvaluator((viewerId, targetId, now) =>
      messagingPolicyService.getProfileContactEligibility(viewerId, targetId, now),
    );
    profileService.setPrivacyUpdatedHook((evt) =>
      realtimeBusService.publishControl({
        type: "privacy.updated",
        userId: evt.userId,
        showOnlineStatus: evt.showOnlineStatus,
        typingIndicatorsEnabled: evt.typingIndicatorsEnabled,
      }),
    );
    const discoveryService = new DiscoveryService(dbHandle, profileVisibilityPolicyService);
    const userReportService = new UserReportService(dbHandle, profileVisibilityPolicyService);
    const studioAssetsService = new StudioAssetsService(
      dbHandle,
      mediaQuarantineService,
      mediaStorageClient,
    );
    const studioService = new StudioService(
      dbHandle,
      config,
      studioAssetsService,
      moderationGatewayService,
      profileVisibilityPolicyService,
      enforcementService,
    );
    const securityRevocationService = new SecurityRevocationService(dbHandle);
    const communityLayoutsService = new CommunityLayoutsService(
      dbHandle,
      config,
      studioAssetsService,
      moderationGatewayService,
      moderationCaseService,
      enforcementService,
    );
    const adminCreativeService = new AdminCreativeService(
      dbHandle,
      config,
      studioAssetsService,
      securityRevocationService,
    );

    const progressionLedgerService = new ProgressionLedgerService(dbHandle);
    const trustEligibilityService = new TrustEligibilityService(
      dbHandle,
      config,
      enforcementService,
      progressionLedgerService,
    );
    const achievementsService = new AchievementsService(dbHandle, progressionLedgerService);
    const leaderboardsService = new LeaderboardsService(dbHandle, progressionLedgerService);
    const progressionAdminService = new ProgressionAdminService(
      dbHandle,
      rbacService,
      progressionLedgerService,
      achievementsService,
      leaderboardsService,
    );

    communitiesService.setTrustEligibilityEvaluator((uid, now) =>
      trustEligibilityService.evaluateFeature(uid, "community.create", now),
    );
    profileService.setProgressionProfileProvider((viewerId, targetId, isFriend) =>
      achievementsService.getPublicProfileProgression(viewerId, targetId, isFriend),
    );
    studioAssetsService.setAchievementEntitlementChecker((uid, assetSlug) =>
      achievementsService.isUserEntitledToAchievementAsset(uid, assetSlug),
    );

    const themeCdnPurgeAdapter = new LocalCdnPurgeAdapter();
    const themeEngineService = new ThemeEngineService(dbHandle);
    const themeAdminService = new ThemeAdminService(
      dbHandle,
      rbacService,
      themeEngineService,
      themeCdnPurgeAdapter,
    );
    const portfolioService = new PortfolioService(
      dbHandle,
      moderationGatewayService,
      profileVisibilityPolicyService,
      enforcementService,
    );
    const mediaTranscodeAdapter = createMediaTranscodeAdapter(config.public.appEnv);

    // Phase 10: Financial Infrastructure, Lifetime Pro, Crypto Payments, Supporter Ecosystem & Admin
    const paymentAppEnv = config.public.appEnv;
    const financialLedgerService = new FinancialLedgerService(dbHandle);
    const paymentVerificationService = new PaymentVerificationService(dbHandle);
    const paymentSecurityService = new PaymentSecurityService(dbHandle);
    const stripePaymentAdapter = new StripePaymentAdapter(
      paymentAppEnv,
      config.public.publicOrigin,
    );
    const paypalPaymentAdapter = new PayPalPaymentAdapter(
      paymentAppEnv,
      config.public.publicOrigin,
    );
    const fiatAdaptersBundle = {
      stripe: stripePaymentAdapter,
      paypal: paypalPaymentAdapter,
    };
    const cryptoPaymentAdapter = new CryptoPaymentAdapterService(dbHandle, paymentAppEnv);
    const paymentEntitlementService = new MembershipEntitlementAndSupporterService(
      dbHandle,
      financialLedgerService,
      enforcementService,
      paymentAppEnv,
      config.public.publicOrigin,
    );
    const paymentOrchestratorService = new PaymentOrchestratorService(
      dbHandle,
      financialLedgerService,
      paymentVerificationService,
      paymentSecurityService,
      fiatAdaptersBundle,
      cryptoPaymentAdapter,
      paymentEntitlementService,
      enforcementService,
      paymentAppEnv,
      config.public.publicOrigin,
    );
    const financeAdminService = new FinanceAdminService(
      dbHandle,
      financialLedgerService,
      paymentOrchestratorService,
      paymentEntitlementService,
      cryptoPaymentAdapter,
      fiatAdaptersBundle,
    );

    // Phase 11: Admin expansion (incidents, staff invites, creators, analytics, SEO,
    // notifications, platform config revisions). No live payment / public registration switches.
    const criticalIncidentsService = new CriticalIncidentsService(dbHandle, rbacService);
    const staffInvitesService = new StaffInvitesService(dbHandle, rbacService);
    const creatorsService = new CreatorsService(dbHandle, rbacService);
    const analyticsService = new AnalyticsService(dbHandle, rbacService);
    const seoAdminService = new SeoAdminService(dbHandle, rbacService);
    const notificationsAdminService = new NotificationsAdminService(
      dbHandle,
      rbacService,
      config.public.appEnv,
    );
    const platformConfigService = new PlatformConfigService(dbHandle, rbacService);
    const filterFalsePositiveService = new FilterFalsePositiveService(dbHandle, rbacService);

    // Phase 12: operational departments (central logs, infrastructure health, readiness register,
    // maintenance flags). Read-mostly; maintenance flags are restrictive locks only and can never
    // enable public registration or payment/finance activation.
    const centralLogsService = new CentralLogsService(dbHandle, rbacService, config.public.appEnv);
    const infrastructureService = new InfrastructureService(
      dbHandle,
      rbacService,
      adminPortalService,
      config,
    );
    const readinessService = new ReadinessService(rbacService, config);
    const maintenanceService = new MaintenanceService(
      dbHandle,
      rbacService,
      config.public.appEnv,
      config.publicRegistrationEnabled,
    );

    // Wire Phase 10 entitlements into Studio Assets, Portfolios & Public Discovery!
    studioAssetsService.setSupporterEntitlementChecker((uid, tier, assetSlug) =>
      paymentEntitlementService.isUserEntitledToSupporterAsset(uid, tier, assetSlug),
    );
    portfolioService.setQuotaResolver((uid) =>
      paymentEntitlementService.resolveEffectiveCommercialQuotas(uid),
    );
    discoveryService.setSupporterLeaderboardProvider(async (viewerId) => {
      const board = await paymentEntitlementService.getPublicSupporterLeaderboard({
        viewerUserId: viewerId,
        limit: 5,
      });
      return board.items.map((item) => ({
        rank: item.rank,
        userId: item.userId ?? `anon-${item.rank}`,
        username: item.username,
        displayName: item.displayName,
        avatarUrl: item.avatarUrl,
        isAnonymous: item.isAnonymous,
        hasProBadge: item.hasProBadge,
        highestMilestoneSlug: item.highestMilestoneSlug,
        highestMilestoneName: item.highestMilestoneName,
        recognizedUsdMinor: item.verifiedLifetimeSupportCents,
      }));
    });

    return {
      module: AuthModule,
      controllers: [
        AuthController,
        RbacController,
        AppealsController,
        AdminController,
        ModerationGatewayController,
        ModerationAdminController,
        MediaController,
        ProfilesController,
        SocialController,
        StudioController,
        StudioAssetsPublicController,
        StudioInternalController,
        CommunityLayoutsController,
        AdminAssetsController,
        AdminLayoutsController,
        SocialFeedController,
        BlogsController,
        BulletinsNotificationsController,
        SocialAdminController,
        ForumsController,
        ForumAdminController,
        RealtimeTicketController,
        PrivateMailController,
        ConversationsController,
        CommunitiesController,
        MessagingAdminController,
        CommunitiesAdminController,
        ProgressionController,
        ProgressionAdminController,
        ThemesController,
        ThemesAdminController,
        PortfolioController,
        PaymentsController,
        FinanceAdminController,
        CriticalIncidentsController,
        StaffInvitesController,
        StaffInviteAcceptController,
        CreatorsController,
        AnalyticsController,
        SeoAdminController,
        NotificationsAdminController,
        PlatformConfigController,
        FilterFalsePositiveController,
        CentralLogsController,
        InfrastructureController,
        ReadinessController,
        MaintenanceController,
        LaunchInvitesAdminController,
        ResendWebhookController,
      ],
      providers: [
        { provide: APP_CONFIG, useFactory: () => config },
        { provide: AUTH_REDIS_CLIENT, useFactory: () => redis },
        { provide: AUTH_DB_HANDLE, useFactory: () => dbHandle },
        { provide: AUTH_OWNS_DB_HANDLE, useValue: ownsDbHandle },
        { provide: AUTH_PASSWORD_SERVICE, useFactory: () => passwordService },
        { provide: AUTH_TOKEN_SERVICE, useFactory: () => tokenService },
        { provide: AUTH_COOKIE_SERVICE, useFactory: () => cookieService },
        { provide: AUTH_CSRF_SERVICE, useFactory: () => csrfService },
        { provide: AUTH_RATE_LIMIT_SERVICE, useFactory: () => rateLimitService },
        { provide: AUTH_ANTIBOT_PROVIDER, useFactory: () => antiBotProvider },
        { provide: AUTH_EMAIL_PROVIDER, useFactory: () => emailProvider },
        { provide: AUTH_BREACHED_PASSWORD_CHECKER, useFactory: () => breachedPasswordChecker },
        { provide: AUTH_AGE_ASSURANCE_PROVIDER, useFactory: () => ageAssuranceProvider },
        { provide: AUTH_MFA_EVALUATOR, useFactory: () => mfaEvaluator },
        { provide: AUTH_MFA_KEY_PROVIDER, useFactory: () => mfaKeyProvider },
        { provide: AUTH_MFA_SERVICE, useFactory: () => mfaService },
        { provide: AUTH_RBAC_SERVICE, useFactory: () => rbacService },
        { provide: AUTH_ELIGIBILITY_SERVICE, useFactory: () => eligibilityService },
        { provide: AUTH_SESSION_SERVICE, useFactory: () => sessionService },
        { provide: AUTH_REGISTRATION_SERVICE, useFactory: () => registrationService },
        { provide: AUTH_LOGIN_SERVICE, useFactory: () => loginService },
        { provide: AUTH_EMAIL_VERIFICATION_SERVICE, useFactory: () => emailVerificationService },
        { provide: AUTH_PASSWORD_RECOVERY_SERVICE, useFactory: () => passwordRecoveryService },
        { provide: AUTH_ACCOUNT_SECURITY_SERVICE, useFactory: () => accountSecurityService },
        { provide: SAFETY_ACCOUNT_ENFORCEMENT_SERVICE, useFactory: () => enforcementService },
        { provide: SAFETY_MODERATION_CASE_SERVICE, useFactory: () => moderationCaseService },
        { provide: SAFETY_APPEALS_SERVICE, useFactory: () => appealsService },
        { provide: SAFETY_ABUSE_SIGNALS_SERVICE, useFactory: () => abuseSignalsService },
        { provide: ADMIN_PORTAL_SERVICE, useFactory: () => adminPortalService },
        { provide: MEDIA_STORAGE_CLIENT, useFactory: () => mediaStorageClient },
        { provide: MODERATION_POLICY_SERVICE, useFactory: () => moderationPolicyService },
        { provide: MEDIA_QUARANTINE_SERVICE, useFactory: () => mediaQuarantineService },
        { provide: MODERATION_GATEWAY_SERVICE, useFactory: () => moderationGatewayService },
        {
          provide: PROFILE_VISIBILITY_POLICY_SERVICE,
          useFactory: () => profileVisibilityPolicyService,
        },
        { provide: PROFILE_SERVICE, useFactory: () => profileService },
        { provide: SOCIAL_GRAPH_SERVICE, useFactory: () => socialGraphService },
        { provide: DISCOVERY_SERVICE, useFactory: () => discoveryService },
        { provide: USER_REPORT_SERVICE, useFactory: () => userReportService },
        { provide: STUDIO_ASSETS_SERVICE, useFactory: () => studioAssetsService },
        { provide: STUDIO_SERVICE, useFactory: () => studioService },
        { provide: SECURITY_REVOCATION_SERVICE, useFactory: () => securityRevocationService },
        { provide: COMMUNITY_LAYOUTS_SERVICE, useFactory: () => communityLayoutsService },
        { provide: ADMIN_CREATIVE_SERVICE, useFactory: () => adminCreativeService },
        {
          provide: CONTENT_VISIBILITY_POLICY_SERVICE,
          useFactory: () => contentVisibilityPolicyService,
        },
        { provide: REMOVAL_PROPAGATION_SERVICE, useFactory: () => removalPropagationService },
        { provide: SOCIAL_FEED_SERVICE, useFactory: () => socialFeedService },
        { provide: BLOGS_SERVICE, useFactory: () => blogsService },
        {
          provide: BULLETINS_NOTIFICATIONS_SERVICE,
          useFactory: () => bulletinsNotificationsService,
        },
        { provide: SOCIAL_ADMIN_SERVICE, useFactory: () => socialAdminService },
        { provide: FORUMS_SERVICE, useFactory: () => forumsService },
        { provide: FORUM_ADMIN_SERVICE, useFactory: () => forumAdminService },
        { provide: REALTIME_CONFIG, useFactory: () => config },
        { provide: REALTIME_BUS_SERVICE, useFactory: () => realtimeBusService },
        { provide: MESSAGING_POLICY_SERVICE, useFactory: () => messagingPolicyService },
        { provide: MESSAGING_SERVICE, useFactory: () => messagingService },
        { provide: COMMUNITIES_SERVICE, useFactory: () => communitiesService },
        { provide: MESSAGING_ADMIN_SERVICE, useFactory: () => messagingAdminService },
        { provide: COMMUNITIES_ADMIN_SERVICE, useFactory: () => communitiesAdminService },
        { provide: PROGRESSION_LEDGER_SERVICE, useFactory: () => progressionLedgerService },
        { provide: TRUST_ELIGIBILITY_SERVICE, useFactory: () => trustEligibilityService },
        { provide: ACHIEVEMENTS_SERVICE, useFactory: () => achievementsService },
        { provide: LEADERBOARDS_SERVICE, useFactory: () => leaderboardsService },
        { provide: PROGRESSION_ADMIN_SERVICE, useFactory: () => progressionAdminService },
        { provide: THEME_CDN_PURGE_ADAPTER, useFactory: () => themeCdnPurgeAdapter },
        { provide: THEME_ENGINE_SERVICE, useFactory: () => themeEngineService },
        { provide: THEME_ADMIN_SERVICE, useFactory: () => themeAdminService },
        { provide: PORTFOLIO_SERVICE, useFactory: () => portfolioService },
        { provide: MEDIA_TRANSCODE_ADAPTER, useFactory: () => mediaTranscodeAdapter },
        { provide: PAYMENT_LEDGER_SERVICE, useFactory: () => financialLedgerService },
        { provide: PAYMENT_VERIFICATION_SERVICE, useFactory: () => paymentVerificationService },
        { provide: PAYMENT_SECURITY_SERVICE, useFactory: () => paymentSecurityService },
        { provide: PAYMENT_FIAT_ADAPTERS, useFactory: () => fiatAdaptersBundle },
        { provide: PAYMENT_CRYPTO_ADAPTER, useFactory: () => cryptoPaymentAdapter },
        { provide: PAYMENT_ENTITLEMENT_SERVICE, useFactory: () => paymentEntitlementService },
        { provide: PAYMENT_ORCHESTRATOR_SERVICE, useFactory: () => paymentOrchestratorService },
        { provide: FINANCE_ADMIN_SERVICE, useFactory: () => financeAdminService },
        { provide: CRITICAL_INCIDENTS_SERVICE, useFactory: () => criticalIncidentsService },
        { provide: STAFF_INVITES_SERVICE, useFactory: () => staffInvitesService },
        { provide: LAUNCH_INVITES_SERVICE, useFactory: () => launchInvitesService },
        { provide: RESEND_WEBHOOK_SERVICE, useFactory: () => resendWebhookService },
        { provide: CREATORS_SERVICE, useFactory: () => creatorsService },
        { provide: ANALYTICS_SERVICE, useFactory: () => analyticsService },
        { provide: SEO_ADMIN_SERVICE, useFactory: () => seoAdminService },
        { provide: NOTIFICATIONS_ADMIN_SERVICE, useFactory: () => notificationsAdminService },
        { provide: PLATFORM_CONFIG_SERVICE, useFactory: () => platformConfigService },
        { provide: FILTER_FALSE_POSITIVE_SERVICE, useFactory: () => filterFalsePositiveService },
        { provide: CENTRAL_LOGS_SERVICE, useFactory: () => centralLogsService },
        { provide: INFRASTRUCTURE_SERVICE, useFactory: () => infrastructureService },
        { provide: READINESS_SERVICE, useFactory: () => readinessService },
        { provide: MAINTENANCE_SERVICE, useFactory: () => maintenanceService },
        { provide: MAINTENANCE_GATE, useFactory: () => maintenanceGate },
        MaintenanceEnforcementGuard,
        RealtimeGateway,
        AuthSessionGuard,
        OptionalAuthSessionGuard,
        AuthCsrfGuard,
        AuthRateLimitGuard,
        RbacPermissionGuard,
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
        AUTH_MFA_KEY_PROVIDER,
        AUTH_MFA_SERVICE,
        AUTH_RBAC_SERVICE,
        AUTH_ELIGIBILITY_SERVICE,
        AUTH_SESSION_SERVICE,
        AUTH_REGISTRATION_SERVICE,
        AUTH_LOGIN_SERVICE,
        AUTH_EMAIL_VERIFICATION_SERVICE,
        AUTH_PASSWORD_RECOVERY_SERVICE,
        AUTH_ACCOUNT_SECURITY_SERVICE,
        SAFETY_ACCOUNT_ENFORCEMENT_SERVICE,
        SAFETY_MODERATION_CASE_SERVICE,
        SAFETY_APPEALS_SERVICE,
        SAFETY_ABUSE_SIGNALS_SERVICE,
        ADMIN_PORTAL_SERVICE,
        MEDIA_STORAGE_CLIENT,
        MODERATION_POLICY_SERVICE,
        MEDIA_QUARANTINE_SERVICE,
        MODERATION_GATEWAY_SERVICE,
        PROFILE_VISIBILITY_POLICY_SERVICE,
        PROFILE_SERVICE,
        SOCIAL_GRAPH_SERVICE,
        DISCOVERY_SERVICE,
        USER_REPORT_SERVICE,
        STUDIO_ASSETS_SERVICE,
        STUDIO_SERVICE,
        SECURITY_REVOCATION_SERVICE,
        COMMUNITY_LAYOUTS_SERVICE,
        ADMIN_CREATIVE_SERVICE,
        CONTENT_VISIBILITY_POLICY_SERVICE,
        REMOVAL_PROPAGATION_SERVICE,
        SOCIAL_FEED_SERVICE,
        BLOGS_SERVICE,
        BULLETINS_NOTIFICATIONS_SERVICE,
        SOCIAL_ADMIN_SERVICE,
        FORUMS_SERVICE,
        FORUM_ADMIN_SERVICE,
        REALTIME_BUS_SERVICE,
        MESSAGING_POLICY_SERVICE,
        MESSAGING_SERVICE,
        COMMUNITIES_SERVICE,
        MESSAGING_ADMIN_SERVICE,
        COMMUNITIES_ADMIN_SERVICE,
        PROGRESSION_LEDGER_SERVICE,
        TRUST_ELIGIBILITY_SERVICE,
        ACHIEVEMENTS_SERVICE,
        LEADERBOARDS_SERVICE,
        PROGRESSION_ADMIN_SERVICE,
        THEME_CDN_PURGE_ADAPTER,
        THEME_ENGINE_SERVICE,
        THEME_ADMIN_SERVICE,
        PORTFOLIO_SERVICE,
        MEDIA_TRANSCODE_ADAPTER,
        PAYMENT_LEDGER_SERVICE,
        PAYMENT_VERIFICATION_SERVICE,
        PAYMENT_SECURITY_SERVICE,
        PAYMENT_FIAT_ADAPTERS,
        PAYMENT_CRYPTO_ADAPTER,
        PAYMENT_ENTITLEMENT_SERVICE,
        PAYMENT_ORCHESTRATOR_SERVICE,
        FINANCE_ADMIN_SERVICE,
        CRITICAL_INCIDENTS_SERVICE,
        STAFF_INVITES_SERVICE,
        LAUNCH_INVITES_SERVICE,
        RESEND_WEBHOOK_SERVICE,
        CREATORS_SERVICE,
        ANALYTICS_SERVICE,
        SEO_ADMIN_SERVICE,
        NOTIFICATIONS_ADMIN_SERVICE,
        PLATFORM_CONFIG_SERVICE,
        FILTER_FALSE_POSITIVE_SERVICE,
        CENTRAL_LOGS_SERVICE,
        INFRASTRUCTURE_SERVICE,
        READINESS_SERVICE,
        MAINTENANCE_SERVICE,
        MAINTENANCE_GATE,
      ],
    };
  }
}
