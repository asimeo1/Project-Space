# Phase 12 — AuthZ / IDOR Regression Index

Consolidated pointer to existing cross-account / privilege regression suites. Phase 12 does **not** replace these; CI continues to run them via package integration jobs.

| Domain | Suite | Notes |
|---|---|---|
| RBAC + staff MFA | `apps/api/src/auth/phase1d-rbac-mfa.integration.test.ts` | Deny-by-default; Step-Up |
| Safety / admin | `apps/api/src/safety/phase1e-1f-safety-admin.integration.test.ts` | Punishment / evidence grants |
| Messaging + adult↔minor + grants | `apps/api/src/messaging/phase8-messaging-communities.integration.test.ts` | Includes session-revoke → realtime disconnect |
| Finance | `apps/api/src/payments/phase10-payments.integration.test.ts` | Zero moderator finance; dual-control |
| Portfolios / studio media | `apps/api/src/portfolios/portfolio-studio-v2.integration.test.ts` | Cross-user isolation |
| Phase 12 ops locks | `apps/api/src/admin/phase12/phase12-security.regression.test.ts` | Maintenance cannot enable registration/finance |
| Staff invite → MFA gate | `apps/api/src/admin/phase11/phase11-admin.integration.test.ts` | Privileged access blocked until MFA |

Minors / age gates are covered inside messaging, profiles, and safety suites rather than a single file.
