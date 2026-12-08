# Punishment Matrix

**Status:** PROVISIONAL — owner must approve durations and escalation thresholds before production enforcement goes live. Do not treat numbers below as final product decisions.

See [`DECISION_REGISTER.md`](DECISION_REGISTER.md) items `PUNISH-*`.

## Punishment types

| Type | Effect |
|---|---|
| Warning | Notice only; recorded |
| Temporary mute | Block social writes; read + appeals retained |
| Extended mute | Longer mute |
| Emergency restriction | Immediate tight restrictions pending review |
| Temporary suspension | No normal access; restricted appeals UI; sessions revoked |
| Permanent termination | No normal access; controlled terminated state; retention for appeals |
| Restoration / reversal | Lift with audit reason |

## Mute blocks (all services)

Cannot: DM/group messages, posts, comments, replies, forum topics/replies, blogs, bulletins, publish profile changes, submit layouts, create communities, send invitations, other restricted social writes.

May: read permitted content; view punishment info; use safety controls; submit appeals.

## Suspension

- Revoke all sessions immediately
- Backend EnforcementGuard denies normal APIs
- Auto-restore when eligible expiry reached
- Admins may lift/adjust with reason

## Termination

- Controlled state (not instant total wipe)
- Preserve approved designs/data for appeal/retention window
- Do not retain indefinitely without lawful purpose

## Provisional escalation (REQUIRES OWNER APPROVAL)

| Class | 1st | 2nd | 3rd+ |
|---|---|---|---|
| Moderate harassment | Warning or short mute | Longer mute | Extended mute / suspend |
| Critical (non-exploit) | Long mute or suspend + quarantine | Suspend | Terminate possible |
| Confirmed severe exploitation / doxx / extortion / CSAM-related | Immediate emergency restriction + incident + lawful reporting path | Terminate as policy directs | — |

Exact hours/days: **unset**. Tracked in Decision Register.

## Consistency requirements

- Central source of truth for account status
- Every write API checks Enforcement
- Realtime propagation to sockets
- Idempotent apply/reverse
- Authoritative server timestamps
- Duplicate moderation events must not double-punish
- Pro Supporters: no immunity

## Notifications

Email + in-platform (+ restricted notice). Include type, policy category, reason, start/end, affected features, appeal availability, case reference. Never attach illegal imagery or raw sensitive evidence to email.
