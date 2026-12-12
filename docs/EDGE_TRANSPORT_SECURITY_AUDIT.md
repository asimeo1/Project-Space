# Edge / Transport Security Audit (Phase 12)

**Status:** Local control map — **not** an independent penetration test.  
**Date:** 2026-12-12 · **Branch:** `phase-12-production-infrastructure`

| Control | Enforcement | Primary evidence |
|---|---|---|
| Cookie security | Host-only; `__Host-` in secure contexts; no shared `Domain=` | `AUTH-COOKIE-HOST-ONLY`; `apps/api` session cookie helpers; `auth.primitives.test.ts` |
| CORS | Explicit origin allow-list; no `*` in staging/production | `packages/config/src/server.ts` + `server.test.ts` |
| CSP (sandbox) | Fail-closed sandbox CSP; separate origin | `apps/sandbox-renderer`; `docs/SANDBOX_THREAT_MODEL.md` |
| CSP (web) | Next.js headers / studio sandbox framing | `apps/web/next.config.ts` |
| Trusted proxies | `TRUSTED_PROXY_HOPS` bounded; client IP derivation | `apps/api/src/auth/client-ip.ts` |
| TLS / DB | `sslmode=verify-full` required in staging/production | `packages/config` staging/prod guards |
| Sandbox eTLD+1 | Must differ from app registrable domain | Config validation + `server.test.ts` Phase 4/12 cases |
| Rate-limit keys | Distinct `RATE_LIMIT_KEY_SECRET`; fail-closed Redis outage | `rate-limit.service.ts` + integration tests |

**Residual:** independent DAST, production edge activation (`CDN-WAF` Accepted but not purchased), and owner-ratified proxy hop counts remain external.
