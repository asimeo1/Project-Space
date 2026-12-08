# Dependency Security Remediation Register

**Status:** Active (Phase 1B)  
**Scope:** Remaining advisories after Phase 1A overrides. Temporary acceptance applies to **controlled local development only** — not production or public deployment.

Related: `PHASE_1A_SECURITY_REVIEW.md`

## Gates (owner-mandated)

| Gate | Deadline |
|---|---|
| Zod production high | Before **Phase 1C** authentication approval |
| PostCSS / Next.js production highs | Before **user-controlled CSS** processing |
| NestJS SSE moderate | Before enabling **SSE** functionality |
| Vitest UI / Tinypool criticals | Investigate now; remediate before **Phase 1G** (sooner if reachable in CI) |
| All unresolved high/critical | Mandatory review before **public deployment** |

Do **not** suppress advisories. Do **not** blindly force major upgrades. Re-run `pnpm audit` / `pnpm audit --prod` after dependency changes.

---

## Production advisories

### REG-DEP-001 — Zod memory exhaustion

| Field | Value |
|---|---|
| Advisory | GHSA-mrhx-c7xc-m3w5 (CVE-2023-54404) |
| Package / version | `zod@3.25.76` |
| Chain | `packages/config` → apps (api/web/worker) |
| Severity | **High** |
| Classification | Production |
| Exploit prerequisites | Attacker submits oversized constrained collections to a Zod array/record schema without length bounds |
| Reachability (now) | Limited — config schemas validate env, not public request bodies; only env-derived `corsOrigins` array |
| Current mitigation | No public Zod request validation yet; keep arrays bounded (`.max()`) when introduced |
| Remediation deadline | Before Phase 1C authentication approval |
| Milestone | 1C (evaluate Zod 4 migration or proven v3 mitigations with bounded schemas on all auth inputs) |
| Verification | `pnpm audit --prod`; auth input schema review; load/fuzz tests on auth DTOs |

### REG-DEP-002 — PostCSS sourceMappingURL file read (high)

| Field | Value |
|---|---|
| Advisory | GHSA-6g55-p6wh-862q (CVE-2026-45623) |
| Package / version | `postcss@8.4.31` |
| Chain | `apps/web` → `next@15.5.29` → `postcss@8.4.31` |
| Severity | **High** |
| Classification | Production (Next dependency) |
| Exploit prerequisites | Attacker-controlled CSS string processed by PostCSS with sourceMappingURL pointing at local files |
| Reachability (now) | Low — no user-controlled CSS pipeline; Next processes first-party styles |
| Current mitigation | Do not process untrusted CSS with PostCSS; UGC CSS deferred to sandbox architecture |
| Remediation deadline | Before user-controlled CSS processing |
| Milestone | Before Profile Studio / layout CSS ingestion (Phase 4–5) |
| Verification | Confirm Next/postcss ≥ patched; untrusted CSS never enters Next PostCSS |

### REG-DEP-003 — PostCSS source map path traversal (high)

| Field | Value |
|---|---|
| Advisory | GHSA-r28c-9q8g-f849 (CVE-2026-73646) |
| Package / version | `postcss@8.4.31` via Next |
| Severity | **High** |
| Classification | Production |
| Exploit prerequisites | Similar to REG-DEP-002 — attacker-controlled CSS / sourceMappingURL |
| Reachability / mitigation / deadline | Same as REG-DEP-002 |
| Milestone | Same as REG-DEP-002 |
| Verification | Same as REG-DEP-002 |

### REG-DEP-004 — PostCSS XSS via unescaped `</style>` (moderate)

| Field | Value |
|---|---|
| Advisory | GHSA-qx2v-qp2m-jg93 (CVE-2026-41305) |
| Package / version | `postcss@8.4.31` |
| Severity | Moderate |
| Classification | Production |
| Exploit prerequisites | Untrusted CSS stringified into HTML `<style>` without escaping |
| Reachability (now) | None for UGC |
| Deadline | With REG-DEP-002/003 before user CSS |
| Milestone | Profile/layout CSS phases |

### REG-DEP-005 — PostCSS incomplete sourceMappingURL fix (moderate)

| Field | Value |
|---|---|
| Advisory | GHSA-fxqj-rqcc-2cmp (CVE-2026-69153) |
| Package / version | `postcss@8.4.31` |
| Severity | Moderate |
| Classification | Production |
| Deadline / milestone | Same as REG-DEP-002 |

### REG-DEP-006 — NestJS SSE injection (moderate)

| Field | Value |
|---|---|
| Advisory | GHSA-36xv-jgw5-4q75 (CVE-2026-35515) |
| Package / version | `@nestjs/core@10.4.22` |
| Chain | `apps/api` → `@nestjs/core` / `@nestjs/platform-express` |
| Severity | Moderate |
| Classification | Production |
| Exploit prerequisites | SSE endpoint emits attacker-influenced `message.type` / `message.id` |
| Reachability (now) | **Not reachable** — no SSE usage in codebase |
| Current mitigation | Do not add `@Sse` / SSE streams until Nest ≥ 11.1.18 |
| Remediation deadline | Before enabling SSE |
| Milestone | When realtime SSE is introduced (or Nest 11 upgrade window) |
| Verification | Nest ≥ 11.1.18; SSE output encoding tests |

---

## Development / CI advisories

### REG-DEP-007 — Vitest UI arbitrary file read/exec (critical)

| Field | Value |
|---|---|
| Advisory | GHSA-5xrq-8626-4rwp (CVE-2026-47429) |
| Package / version | `vitest@2.1.9` |
| Severity | **Critical** (dev) |
| Classification | Development |
| Exploit prerequisites | Vitest UI server listening, especially network-exposed / Windows |
| Reachability (now) | Scripts use `vitest run` only; CI does not start Vitest UI; do not bind UI to `0.0.0.0` |
| Current mitigation | Ban Vitest UI in CI; document no `--api` / UI host exposure |
| Remediation deadline | Before Phase 1G (sooner if CI/dev exposure found) |
| Milestone | Tooling upgrade PR (Vitest ≥ 3.2.6) before 1G |
| Verification | `pnpm audit`; confirm CI uses `vitest run`; no UI workflow |

### REG-DEP-008 / REG-DEP-009 — Tinypool prototype pollution RCE (critical)

| Field | Value |
|---|---|
| Advisories | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr |
| Package / version | `tinypool@1.1.1` via Vitest |
| Severity | **Critical** (dev) |
| Classification | Development |
| Exploit prerequisites | Attacker-controlled worker/pool options (prototype pollution gadget) |
| Reachability (now) | Local/CI test runners only; not production runtime |
| Current mitigation | No untrusted pool option input; upgrade with Vitest |
| Deadline | Before Phase 1G (with REG-DEP-007) |
| Milestone | Vitest major upgrade |
| Verification | Audit clear of tinypool criticals after upgrade; CI green |

### REG-DEP-010 — Vite launch-editor / related (high + moderate, dev)

| Field | Value |
|---|---|
| Advisory (high) | GHSA-587h-7wmj-h5pm via `vite@5.4.21` (Vitest) |
| Additional | Multiple moderate Vite/`@vitest/mocker`/esbuild advisories — see Phase 1A security review |
| Classification | Development |
| Mitigation | Do not expose Vite/Vitest dev servers publicly; upgrade with Vitest |
| Deadline | Before Phase 1G with Vitest upgrade |

---

## Already remediated (Phase 1A overrides)

Kept via root `pnpm.overrides`: `multer@2.5.0`, `body-parser@1.20.9`, `qs>=6.16.1`, `file-type@21.3.2`. Do not remove without re-audit.

---

## Change log

| Date | Change |
|---|---|
| 2026-12-09 | Register created at Phase 1B start; owner remediation gates recorded |
