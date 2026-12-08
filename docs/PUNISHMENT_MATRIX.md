# Punishment Matrix & Enforcement Consistency

**Status:** Architecture expanded (P0-08). **Durations/escalation still Unresolved** (`PUNISH-DURATIONS`, `PUNISH-ESCALATION`).

## Punishment types

Warning · Temporary mute · Extended mute · Emergency restriction · Temporary suspension · Permanent termination · Restoration / reversal

## Mute behaviour

Muted users cannot perform social writes (messages, posts, comments, forums, blogs, bulletins, profile publish, layouts, communities, invitations, etc.).  
Retain read (where permitted), punishment info, safety controls, appeals.

## Suspension / termination

- Revoke sessions immediately; backend EnforcementGuard denies normal APIs  
- Restricted appeals authentication surface only  
- Termination = controlled state; retain data for appeal/retention — not instant wipe  

## Effective restriction model (P0-08)

**Authoritative source:** compute `effective_restrictions` from **all active punishment records** + user status, inside a transaction.

Do **not** treat a single `users.status` flag as sufficient without reconciling active punishments.

### Precedence (highest wins for account access class)

1. Permanent termination  
2. Temporary suspension  
3. Emergency restriction (may also set **capability-specific** flags independent of mute)  
4. Extended / temporary mute  
5. Warning (no access class change)  
6. Normal access  

### Overlapping punishments

- Multiple active rows allowed.  
- Reversing punishment A **must not** clear punishment B.  
- After any reverse/expire, **recompute** effective restrictions and user status.  
- Example: mute + later suspension; reversing mute ⇒ still suspended.

### Emergency restrictions

May include independent capability bits (e.g. block messaging but allow appeals) stored on the punishment `capabilities` JSON — not only a single rank enum.

## Enforcement operations

| Requirement | Spec |
|---|---|
| Apply | Idempotent by `(case_id, punishment_type, dedupe_key)` |
| Reverse | Independent per punishment row; reason required |
| Expire | Scheduler/worker reconciles `ends_at`; authoritative server time |
| Concurrency | Row locks / transactional updates on user+punishments |
| Sessions | Invalidate on suspend/terminate/emergency as configured |
| Sockets | Emit `account:restriction` + disconnect writers |
| Notify | Single consistent notice per apply/reverse (no contradictions) |
| Audit | Full history immutable |

## Provisional escalation

Durations **unset**. Do not hardcode finals. Config-driven matrix only.

## Pro Supporters

Zero moderation immunity.
