# Phase 12 / 13 — AuthZ / IDOR Regression Index

Consolidated pointer to existing cross-account / privilege regression suites. Phase 12/13 do **not** replace these; CI continues to run them via package integration jobs.

| Domain | Suite | Notes |
|---|---|---|
| RBAC + staff MFA | `apps/api/src/auth/phase1d-rbac-mfa.integration.test.ts` | Deny-by-default; Step-Up |
| Safety / admin | `apps/api/src/safety/phase1e-1f-safety-admin.integration.test.ts` | Punishment / evidence grants |
| Messaging + adult↔minor + grants | `apps/api/src/messaging/phase8-messaging-communities.integration.test.ts` | Includes session-revoke → realtime disconnect |
| Finance | `apps/api/src/payments/phase10-payments.integration.test.ts` | Zero moderator finance; dual-control |
| Portfolios / studio media | `apps/api/src/portfolios/portfolio-studio-v2.integration.test.ts` | Cross-user isolation |
| Phase 12 ops locks | `apps/api/src/admin/phase12/phase12-security.regression.test.ts` | Maintenance cannot enable registration/finance |
| Staff invite → MFA gate | `apps/api/src/admin/phase11/phase11-admin.integration.test.ts` | Privileged access blocked until MFA |
| **Phase 13 launch invites** | `apps/api/src/auth/phase13-launch-invites.integration.test.ts` | Invite redeem; revoke; caps; `launch.invites.manage` RBAC; public reg stays off |
| **Phase 13 age-assurance seam** | `apps/api/src/auth/providers/security-boundaries.ts` + auth primitives unit | Synthetic rejected outside local/test; DOB not peer-visible |
| **Phase 13 Resend config** | `packages/config/src/server.test.ts`, `apps/api/src/auth/providers/email.provider.test.ts`, `apps/worker/src/outbox-dispatcher.test.ts` | Resend shape allowed; inactive without secrets; staging/prod refuse Mailpit |

Minors / age gates are covered inside messaging, profiles, and safety suites rather than a single file.
