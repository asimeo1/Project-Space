# Phase 13 — Visual & Functional QA Notes

**Status:** Partial — material dead/misleading UI addressed; full theme/environment matrix not re-executed on this branch.  
**Date:** 2026-12-12

## Route / UX fixes this phase

| Surface | Before | After |
|---|---|---|
| `/invite` | Placeholder / misleading stub | Controlled-invite redemption UX wired to invite-only registration |
| `/register?invite=` | No invite path | Accepts invite token when `INVITE_ONLY_REGISTRATION_ENABLED` |
| Admin launch invites | Missing | API `/v1/admin/launch-invites` (permission `launch.invites.manage`); UI page may remain thin — honesty over fake console |

## Baselines not re-run (honest)

| Check | Status |
|---|---|
| 12 themes × 49 environments smoke | **Not re-executed** this pass — prior Phase 9.5 evidence stands until next design pass |
| Admin Verdana departments | Unchanged layout; new invite admin is API-first |
| a11y + 390px baseline | No intentional regression; no new Playwright a11y suite added in Phase 13 |
| Creative asset honesty | No fake bulk artwork added |

## Privacy / legal drafts

- `docs/DATA_PROCESSING_INVENTORY.md` — processing map (Proposed vendors)
- `docs/legal/DRAFT_POLICY_PACK.md` — **draft for lawyer review only**; not professional legal advice

## Classification

**Partial** for WS-N. Material invite UX fixed. Full visual matrix remains owner/design follow-up, not a silent “complete.”
