# Admin Permissions Model

**Status:** Proposed matrix — refine in Decision Register before production staff invites.

## Roles

| Role | Purpose |
|---|---|
| Owner | Full control including billing, staff, destructive config |
| SuperAdmin | Near-full operational control |
| Admin | Broad ops excluding some owner-only actions |
| TrustSafetyLead | Incidents, evidence, investigations, filter activation, legal escalate |
| Moderator | Reports, content removal, warns/mutes |
| SupportAgent | Limited user lookup, appeals intake, session revoke with reason |
| BusinessAnalyst | Aggregated analytics only |
| ContentManager | Assets, SEO, landing copy, achievements — no message investigation |
| OfficialCreator | Creator badge + campaign tools — no moderation/PII |
| User | Standard member |
| Pro Supporter | Entitlement only — **zero** staff power |

## Capability matrix (summary)

| Capability | Owner | SuperAdmin | T&S Lead | Moderator | Support | Analyst | Content | Creator |
|---|---|---|---|---|---|---|---|---|
| View aggregated analytics | Y | Y | Y | limited | limited | Y | limited | N |
| User PII lookup | Y | Y | Y | limited | limited | N | N | N |
| Raw IP / device history | Y | Y | Y | N | N | N | N | N |
| Apply mute/warn | Y | Y | Y | Y | N | N | N | N |
| Suspend | Y | Y | Y | lead-approve | N | N | N | N |
| Terminate | Y | Y | Y | N | N | N | N | N |
| Conversation investigation | Y | Y | Y | case-assigned | N | N | N | N |
| Evidence access | Y | Y | Y | N | N | N | N | N |
| Filter rule activate | Y | Y | Y | dry-run only | N | N | N | N |
| Layout approve/reject | Y | Y | Y | Y | N | N | Y | N |
| Staff invite / roles | Y | Y | N | N | N | N | N | N |
| Billing / Stripe | Y | Y | N | N | N | read | N | N |
| Platform config | Y | Y | limited | N | N | N | limited | N |
| MFA required | Y | Y | Y | Y | Y | Y | Y | Y* |

\*Creator accounts that are also staff follow staff MFA. Pure creator: strong auth; MFA strongly recommended.

## Rules

1. Consequential actions require confirmation + reason.
2. Every privileged read/write writes `audit_logs`.
3. Investigation access is purpose-limited and case-based — no casual inbox browsing.
4. Sensitive incident alerts must not paste harmful content into email/push.
5. Staff accounts created via invite — no shared permanent passwords.
6. Community moderator ≠ platform moderator.

## Admin departments (target)

Overview, Users, Staff, Creators, Moderation, Reports, Critical Incidents, Punishments, Appeals, Conversation Investigations, Filtering, AI Moderation, Forums, Groups, Layouts, Assets, Posts, Achievements, Levels/XP, Leaderboards, Pro Supporters, Landing, Analytics, User Tracking/Security, SEO, Business, Billing, Notifications, Platform Config, Central Logs.

Ship incrementally; never fake metrics.
