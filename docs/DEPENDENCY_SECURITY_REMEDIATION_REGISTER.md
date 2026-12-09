# Dependency Security Remediation Register

**Status:** Active (Phase 1B Revision 1 — Enforced in CI via `security/dependency-audit-baseline.json` + `scripts/check-dependency-audit.mjs`)  
**Scope:** Tracks all remaining dependency advisories after Phase 1A overrides and Phase 1B Revision 1 upgrades. Temporary exceptions apply to **controlled local/CI development only** — never production or public deployment.

Related: `PHASE_1A_SECURITY_REVIEW.md`, `PHASE_1B_EXTERNAL_AUDIT_RESPONSE.md` (`P1B-10`), `security/dependency-audit-baseline.json`

## Enforced CI Gate (`pnpm security:audit`)

- Executes BOTH `pnpm audit --json --prod` and `pnpm audit --json` (full workspace) to establish authoritative `prod` vs `dev` scope for every advisory.
- Strictly validates process exit codes (`0` or `1` only), signals, and JSON schema (rejects `null`, arrays, registry error payloads, and malformed advisory entries).
- Validates real calendar ISO dates for `expiresAt` (rejects impossible dates such as `2026-02-30`) and rejects duplicate baseline exceptions.
- Enforces approved exception **severity** and **scope**: fails closed on any `high -> critical` escalation, any `dev`-only exception affecting production dependencies, any unapproved `high`/`critical` advisory, or any expired exception (`today > expiresAt`).
- Every exception must be listed individually in `security/dependency-audit-baseline.json` with justification, scope, severity, remediation milestone, and calendar expiration date.

## Gates (owner-mandated)

| Gate | Status (Phase 1B Rev 1) | Deadline |
|---|---|---|
| Zod production high (`GHSA-mrhx-c7xc-m3w5`) | **Remediated (`zod@4.6.7`, 0 active exceptions)** | Closed in Phase 1B-S Stage A |
| PostCSS / Next.js production highs & moderates | **Remediated** (`postcss >=8.5.23` override; 0 PostCSS advisories) | Closed in Phase 1B Rev 1 |
| Vitest UI / Tinypool dev criticals & Vite dev high | **Remediated** (`vitest ^4.1.12`, `vite ^6.4.4`, `tinypool >=2.1.2`; 0 critical advisories) | Closed in Phase 1B Rev 1 |
| NestJS SSE moderate (`GHSA-36xv-jgw5-4q75`) | **Open (moderate, unreachable — no SSE usage)** | Before enabling **SSE** functionality |
| All unresolved high/critical | Mandatory review before **public deployment** | Launch blocker |

Do **not** suppress advisories broadly. Re-run `pnpm security:audit` after any dependency change.

---

## Remaining Advisories (3 total: 0 critical, 0 high, 2 moderate, 1 low — 0 active exceptions)

### REG-DEP-006 — NestJS SSE injection (Moderate — Production)

| Field | Value |
|---|---|
| Advisory | `GHSA-36xv-jgw5-4q75` (CVE-2026-35515) |
| Package / version | `@nestjs/core@10.4.22` (patched in `>=11.1.18`) |
| Chain | `apps/api` → `@nestjs/core` / `@nestjs/platform-express` |
| Severity | Moderate |
| Reachability (now) | **Not reachable** — zero `@Sse` / Server-Sent Events usage in codebase |
| Current mitigation | Prohibit SSE endpoints until NestJS 11 major upgrade (`>=11.1.18`) |
| Remediation deadline | Before enabling SSE functionality |

### REG-DEP-011 / REG-DEP-012 — esbuild dev server advisories (Moderate + Low — Development)

| Field | Value |
|---|---|
| Advisories | `GHSA-67mh-4wv8-2f99` (moderate, `esbuild <=0.24.2` via `tsup`/`drizzle-kit`), `GHSA-g7r4-m6w7-qqqr` (low, `esbuild >=0.27.3 <0.28.1` via `tsx`) |
| Classification | Development / build tooling only (not bundled into runtime) |
| Reachability (now) | Low — `esbuild` dev server is never run or exposed |
| Remediation milestone | Upstream `tsup`/`drizzle-kit`/`tsx` minor upgrades |

---

## Remediated Advisories

### Remediated in Phase 1B-S Stage A (1 production high advisory eliminated — 0 active exceptions)
- **REG-DEP-001 (Zod production high `GHSA-mrhx-c7xc-m3w5`):** Upgraded `@retro-social/config` from `zod@^3.24.1` to verified published `zod@^4.6.7`, adapted `public.ts` (`z.url()`), regenerated `pnpm-lock.yaml` (confirmed zero `<4.6.6` `zod` entries remain), and cleared `security/dependency-audit-baseline.json` (`exceptions: []`). Verified `pnpm security:audit` passes with **0 critical, 0 high, 0 active exceptions**.

### Remediated in Phase 1B Revision 1 (18 advisories eliminated)
- **REG-DEP-002 / 003 / 004 / 005 (PostCSS ×4: 2 high, 2 moderate):** Eliminated via `pnpm.overrides.postcss = ">=8.5.23"`.
- **REG-DEP-007 (Vitest UI critical `GHSA-5xrq-8626-4rwp` + `@vitest/mocker` moderates):** Eliminated by upgrading workspace `vitest` to `^4.1.12`.
- **REG-DEP-008 / 009 (Tinypool criticals `GHSA-5gmw-xhrv-c9v3`, `GHSA-85c8-ppgw-ccpr`):** Eliminated via `vitest@^4.1.12` + `pnpm.overrides.tinypool = ">=2.1.2"`.
- **REG-DEP-010 (Vite high `GHSA-587h-7wmj-h5pm` + 6 moderate + 1 low):** Eliminated via `vite@^6.4.4` + `pnpm.overrides.vite = ">=6.4.4"`.

### Remediated in Phase 1A
- `multer@2.5.0`, `body-parser@1.20.9`, `qs>=6.16.1`, `file-type@21.3.2` via root `pnpm.overrides`.

---

## Change Log

| Date | Change |
|---|---|
| 2026-12-09 | Register created at Phase 1B start; owner remediation gates recorded |
| 2026-12-09 | Phase 1B Revision 1 (`P1B-10`): remediated all 3 dev criticals (Vitest/Tinypool), Vite high, and all 4 PostCSS advisories (22 → 4 total advisories; 0 critical, 1 tracked expiring high for Zod); enforced fail-closed CI gate `scripts/check-dependency-audit.mjs` |
| 2026-12-09 | Phase 1B Final Targeted Hardening (`REV1-02`): hardened `scripts/check-dependency-audit.mjs` with strict plain-object/advisory schema validation, real calendar expiration validation, duplicate exception detection, exact severity enforcement (`high -> critical` fails closed), dual `--prod` + full audit scope enforcement, and strict process exit/signal validation |
| 2026-12-09 | Phase 1B-S Stage A: remediated `REG-DEP-001` (`GHSA-mrhx-c7xc-m3w5`) by upgrading `@retro-social/config` to `zod@4.6.7` and clearing `security/dependency-audit-baseline.json` (`exceptions: []`; 0 critical / 0 high / 0 active exceptions) |
| 2026-12-09 | Phase 1C Stage 1C.1: added `@node-rs/argon2@2.2.2` (zero transitive dependencies), `ioredis@^5.4.2`, `zod@^4.6.7`, and `@retro-social/db` to `apps/api`; verified `pnpm security:audit` remains at 0 critical, 0 high, 3 moderate/low, 0 active exceptions |
| 2026-12-10 | Phase 1G Foundation Security Audit: added `@playwright/test@^1.59.1` as devDependency in `apps/web` for browser-level E2E smoke testing; re-verified `pnpm security:audit` (`0` critical, `0` high, `2` moderate [`GHSA-36xv-jgw5-4q75` unreachable SSE in `@nestjs/core@10.4.22`, `GHSA-67mh-4wv8-2f99` dev-only `esbuild<=0.24.2`], `1` low [`GHSA-g7r4-m6w7-qqqr` dev-only `esbuild<0.28.1`], `0` active exceptions) and `pnpm security:secrets` (Gitleaks v8.28.0 — 0 leaks) |
