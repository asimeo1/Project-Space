# DRAFT POLICY PACK — NOT LEGAL ADVICE

> ## ⚠️ DRAFT — NOT LEGAL ADVICE — NOT FOR PUBLICATION
>
> This document is an **internal drafting aid** prepared by engineering for the owner and for **qualified counsel**. It is **not** legal advice, **not** a finished policy, and **must not be published, linked from the product, or presented to users** in its current form.
>
> - No lawyer has reviewed it. Jurisdiction, entity, governing law and regulatory posture are **Unknown / Unset**.
> - Nothing here records an owner decision. `LEGAL-TOS`, `LEGAL-PRIVACY`, `LEGAL-STANDARDS`, `LEGAL-REPORT`, `AGE-ASSURANCE-PROVIDER`, `RETENTION` and finance decisions remain **Unset** in `DECISION_REGISTER.md`.
> - Bracketed items such as `[ENTITY]`, `[JURISDICTION]`, `[CONTACT]` are **deliberate placeholders**. The public product name **Weblune** and domains `weblune.space` / `weblune.me` are accepted identity decisions only. Substituting the product name here does **not** constitute legal approval, counsel review, or publication authorization.
> - Statements about what the platform does are **repository facts as of the Phase 13 branch** and describe local/CI behaviour. Hosted behaviour is **unobserved**. Payments are **disabled and externally unverified**.
> - Publishing counsel-approved versions is a prerequisite for PRR #20 (Privacy), #21 (Terms), #22 (Community Standards) and for Controlled Launch Stage 2 (`CONTROLLED_LAUNCH_PLAN.md`).

**Project:** Weblune (public name) · internal codename Project Space · **Prepared:** 2026-12 · **Status:** unpublished draft
**Companions:** [`../DATA_PROCESSING_INVENTORY.md`](../DATA_PROCESSING_INVENTORY.md) · [`../MODERATION_POLICY.md`](../MODERATION_POLICY.md) · [`../PUNISHMENT_MATRIX.md`](../PUNISHMENT_MATRIX.md) · [`../CHILD_SAFETY.md`](../CHILD_SAFETY.md) · [`../AGE_ASSURANCE_ARCHITECTURE.md`](../AGE_ASSURANCE_ARCHITECTURE.md) · [`../PRODUCTION_READINESS_REGISTER.md`](../PRODUCTION_READINESS_REGISTER.md)

---

## 0. How to use this pack

1. Counsel reviews each section's **outline** and **question list**; the outlines are scaffolding, not wording to adopt.
2. Owner answers the **Questions for owner** and **Questions for counsel**; answers are recorded in `DECISION_REGISTER.md` by the owner (never by an agent).
3. Product copy is implemented only from counsel-approved text. The consent system (`legal_policies`, `legal_consent_records`) already versions and records acceptance; it holds **no** approved text today.
4. Re-run the propagation check (every place a policy is referenced in UI/emails) after any change.

---

## 1. Terms of Service (`LEGAL-TOS`, PRR #21)

### 1.1 Outline (scaffold only)

- Who we are `[ENTITY]`, contact `[CONTACT]`, governing law/venue `[JURISDICTION]`.
- Eligibility: **16+** minimum age enforced from a **self-declared** date of birth (server-side); self-declaration is **not** age verification. 16–17 accounts receive restricted capabilities; adult-gated features require **verified** adult status from a future assurance path (see §4) — not from DOB alone.
- Account responsibilities: accurate information, credential security, MFA availability, one-account rules, staff accounts never created via public registration.
- Invite-only access during controlled launch; invitations are non-transferable and revocable; invitations never waive age, email, anti-bot or terms acceptance.
- User content: ownership, licence granted to the platform to host/display, moderation rights, removal, takedown process.
- Profile customisation: sandboxed rendering; prohibition on attempting to escape the sandbox, exfiltrate data or abuse layouts (`SANDBOX_THREAT_MODEL.md`).
- Acceptable use → incorporates Community Standards (§3).
- Moderation, enforcement and appeals → incorporates §6.
- Messaging and communities: private-message scope, reporting, evidence preservation in safety cases.
- Paid features, supporter recognition, refunds → **only if and when finance activates** (§7). Until then terms must not describe live payments.
- Suspension/termination; data export/deletion cross-reference to Privacy Policy.
- Disclaimers, limitation of liability, indemnity, changes to terms, notice method, severability, dispute resolution — **counsel-only**.

### 1.2 Questions for owner

1. Which legal entity operates the service, and where is it established?
2. Is the product a hobby project, a registered business, or a non-profit? (Affects liability and consumer-law posture.)
3. Are user-generated works licensed non-exclusively to the platform only, or is broader reuse intended (explicitly not assumed here)?
4. Should arbitration/class-waiver clauses be considered at all, given the target regions?
5. How should terms change notices be delivered (email via Resend, in-app banner, both)?

### 1.3 Questions for counsel

1. Minimum age 16: is parental-consent logic required in any target jurisdiction at 16–17 (for example for data processing or contracts)?
2. Enforceability of click-wrap acceptance recorded in `legal_consent_records` (version, timestamp, IP-derived data policy).
3. Safe-harbour / intermediary-liability regime applicable to UGC, notice-and-takedown formalities and repeat-infringer policy.
4. Online-safety statutes applicable to a social platform with private messaging (risk assessments, transparency reports, designated contacts).
5. Interaction between ToS and consumer-protection law if paid features ever activate.

---

## 2. Privacy Policy (`LEGAL-PRIVACY`, PRR #20)

### 2.1 Outline (scaffold only)

- Controller identity and contact; DPO/representative requirement (`Unknown`).
- Categories of data collected (see `DATA_PROCESSING_INVENTORY.md`): account/credentials, date of birth and age state, sessions and device summary, security events, profile content, messages, moderation evidence, notifications, transactional email, analytics aggregates, consent records, invite tokens (hashed).
- Purposes and **legal bases** per category `[COUNSEL]`.
- **Server-side moderation disclosure** (required by `DECISION_REGISTER.md` `LEGAL-PRIVACY` note): automated and human review of content, including content in private messaging where a report or safety signal triggers review, and exactly which automated checks run.
- Processors/sub-processors (proposed set only; none contracted): Vercel (web), Railway (API/worker/sandbox/Redis), Supabase (Postgres), Cloudflare (R2/WAF/Turnstile), Resend, Sentry, Better Stack, age-assurance vendor, moderation vendor(s). Fly.io remains a documented legacy alternative. **Each is Proposed or Unset; list only vendors actually engaged at publication time.**
- International transfers `[COUNSEL]`.
- Retention periods → **Unset**; do not publish numbers until owner/counsel ratify `RETENTION`, `SAFETY-EVIDENCE-RETENTION`, `ABUSE-SIGNAL-RETENTION`, `MEDIA-RETENTION-WINDOWS`, `AUTH-TELEMETRY-RETENTION`, `BACKUP-RETENTION`.
- User rights (access, rectification, erasure, portability, objection, restriction) and the request process; response timelines `[COUNSEL]`.
- Children and minors: 16+ service; protections for 16–17 (§4).
- Cookies: opaque server-managed session cookie (`__Host-` prefix when hosted); no advertising cookies; analytics are aggregate-only. Whether a cookie banner is legally required is a **counsel question**.
- Security measures (summary only; never overstate: logs are **not** tamper-proof; audit tables are append-only at the DB-permission level, not WORM).
- Breach notification commitments `[COUNSEL]` (no SOP is ratified yet, PRR #23).
- Changes to policy; contact and complaint route (supervisory authority).

### 2.2 Questions for owner

1. Target launch regions (affects GDPR/UK GDPR/CCPA-style regimes)?
2. Will any analytics, advertising or third-party tracking ever be used? (Current design: none beyond aggregates.)
3. Acceptable response time and staffing for data-subject requests?
4. Are message contents ever to be used for model training or tuning? (Current stance: **no**; any vendor must be contractually barred.)

### 2.3 Questions for counsel

1. Lawful basis for server-side scanning of private messages and for retaining safety evidence; any restrictions in target regions.
2. Whether a DPIA is required (children/age data, automated moderation, large-scale profiling-like features such as leaderboards).
3. Required content of notices when using age-assurance vendors that may process biometrics or ID documents.
4. DPA terms and sub-processor flow-down for each proposed vendor; data-location requirements.
5. Whether stored date of birth has special treatment and how long it may be kept after verification.

---

## 3. Community Standards (`LEGAL-STANDARDS`, PRR #22)

### 3.1 Outline (scaffold only; policy basis in `MODERATION_POLICY.md`)

- Purpose and tone consistent with the product's creative-expression focus.
- Prohibited content and conduct categories (aligned to the moderation taxonomy): child-safety violations (zero tolerance), sexual content involving minors, sexual exploitation, harassment and hate, threats and violence, self-harm content, doxxing/privacy violations, impersonation, spam/scams, malware/phishing, ban evasion, platform manipulation (XP/leaderboard/engagement fraud), illegal goods/services, copyright/IP violations.
- Adult/mature content rules, labelling and age gating — **owner policy decision required** (`MSG-ADULT-MINOR`, adult–minor interaction policy PRR #17 are Unset).
- Profile customisation boundaries (no deceptive overlays, no hidden content, no sandbox abuse).
- Reporting: how to report, what happens next, protection against retaliation.
- Enforcement ladder summary (details in §6; durations are **Unset**: PRR #19).

### 3.2 Questions for owner

1. Is any sexual or mature content permitted for verified adults, and if so in which surfaces?
2. Position on AI-generated content, satire/parody, and artistic nudity?
3. Rules for self-harm discussions (support resources vs. removal)?
4. Language coverage of the standards at launch (EN only, or EN/BG/JA given the evaluation corpus)?
5. What is the tone of enforcement notices (see `enforcement_notice` email template)?

### 3.3 Questions for counsel

1. Which categories must be removed expeditiously by law in target jurisdictions, with what timelines?
2. Wording that is enforceable but avoids over-promising proactive monitoring.
3. Treatment of lawful-but-awful content, and consistency obligations when enforcing.

---

## 4. Age Policy (PRR #11, #17; `AGE-REGISTRATION-SELF-DECLARED-16PLUS` Accepted; `AGE-ASSURANCE-PROVIDER` Unset)

### 4.1 Facts to reflect (repository, local/CI)

- Service is **16+**. Owner-accepted registration model: **self-declared DOB + server-side 16+ enforcement** (`AGE-REGISTRATION-SELF-DECLARED-16PLUS`). DOB alone is **self-declared**, never `verified` (`AGE_ASSURANCE_ARCHITECTURE.md`).
- Members cannot self-serve change DOB after registration; staff corrections use audited `age.dob.correct` only and cannot relax adult gates without verified evidence.
- 16–17 accounts are fail-closed for adult-gated capabilities and have minor-specific protections (for example friend-request and discovery restrictions).
- Reports that a user is under 16 use dedicated moderation category `underage_account` (human review; **no auto-ban** on report alone) — distinct from CSAM/`child_exploitation` paths.
- No age-assurance vendor is selected or activated for **verified** unlock. Shortlist (Proposed, not chosen): Yoti, Persona, Veriff. **Counsel must advise** where self-declaration is insufficient for launch jurisdictions.
- Sub-processors (proposed): prefer accurate hosting names (Vercel web, Railway backends, Supabase Postgres, etc.) when policies are counsel-published.

### 4.2 Outline (scaffold only)

- Minimum age and how it is checked; what happens if a user is found to be under 16 (account action, data handling) `[COUNSEL]`.
- What "adult-verified" means and which features need it; verification method and what the vendor sees/keeps.
- Protections for 16–17 users (no discovery to unknown adults, restricted messaging, no public supporter rankings or payments).
- Parent/guardian contact route `[COUNSEL]`.
- Appeals of age determinations.

### 4.3 Questions for owner

1. Which features are adult-only (messaging with strangers, mature content, payments, leaderboards)?
2. Is adult–minor direct messaging allowed at all, restricted to existing friends, or prohibited?
3. Is ID-document verification acceptable, or only facial age estimation, or neither?
4. Fallback if a user refuses verification: reduced feature set, or no access to adult-gated surfaces only?

### 4.4 Questions for counsel

1. Required age-assurance assurance level in target regions for a platform with private messaging and user-generated content.
2. Handling of the 16–17 band regarding consent and contract capacity.
3. Retention limits and special-category treatment of verification artefacts.
4. Duties on discovering an under-16 user and on reporting child-safety concerns (ties to §5/`LEGAL-REPORT`).

---

## 5. Child safety and legal reporting (`LEGAL-REPORT`, PRR #16) — supporting section

Not a public policy by itself but a required input to ToS/Privacy/Community Standards.

- **Questions for counsel:** which authority(ies) receive reports (for example the national hotline/clearinghouse in the operating jurisdiction); mandatory reporting triggers and deadlines; preservation obligations and duration; whether hash-matching specialist services may be used and under what agreement; staff exposure/welfare and access controls for evidence.
- **Questions for owner:** who is the named human on-call for critical safety cases; what is the out-of-hours path; is a retained external trust-and-safety adviser planned?
- Note: current engineering supports legal-hold preservation and critical severity classification, but **no reporting SOP is written or approved** and no CSAM hash-matching vendor is configured.

---

## 6. Moderation Policy (public-facing summary) (`MODERATION_POLICY.md`, PRR #19, #28)

### 6.1 Outline (scaffold only)

- What is moderated (profiles, posts, blogs, forum, comments, uploads, usernames, messages on report/safety signal) and how (automated pre-checks, vendor-assisted review when configured, human review).
- Automated decisions: what is automatic vs. human; **infrastructure failure is not treated as a violation** (users are not punished for provider outages; content may be held instead).
- Enforcement ladder and factors; temporary vs. permanent actions; evidence preservation.
- **Appeals**: how to appeal, who decides, timelines, final decisions. (The platform has an appeals module; staffing and SLAs are Unset.)
- Transparency: what is published, if anything.
- Statement of limits: moderation is not perfect; no guarantee of removal times.

### 6.2 Questions for owner

1. Appeals SLA and who staffs it at each launch stage?
2. Will punishment durations and thresholds be published, or described only by category (`PUNISH-DURATIONS`, `PUNISH-ESCALATION` Unset)?
3. Which moderation vendor(s), if any, and are users told by name?
4. Do you intend to publish transparency reports?

### 6.3 Questions for counsel

1. Notice-and-action and statement-of-reasons obligations for removals and restrictions.
2. Requirements for human review of automated decisions and appeal mechanics.
3. Whether the enforcement ladder wording creates contractual commitments.

---

## 7. Payments Policy (**inactive** — `FINANCE-PRODUCTION-ACTIVATION-GATE` Unset, hard stop)

> **No payment is live.** This section exists so counsel can scope the work *before* any activation. Do not publish payment terms until the Phase 10 External Validation Milestone gates and a counsel/tax review are complete and the owner separately authorises activation.

### 7.1 Facts to reflect if/when relevant (repository, local/CI)

- Voluntary, non-recurring supporter contributions and a Lifetime Pro entitlement are modelled; provisional amounts and milestone ladder are `Provisional/Proposed`.
- Payments are restricted to verified-email adults in good standing (`PAYMENT-ADULT-ELIGIBILITY-POLICY`, Proposed).
- Crypto is **receive-only / watch-only**; the application holds no keys and sends nothing; refunds on-chain are executed offline by the owner (`CRYPTO-MANUAL-TREASURY-REFUNDS`, Proposed).
- Supporter recognition is opt-in with anonymity options.

### 7.2 Questions for owner

1. Which payment methods (card via Stripe, PayPal, crypto) are actually intended, and in which countries?
2. Is "Pro" a purchase of digital goods, a donation, or a membership? (Determines consumer law and tax treatment.)
3. Who is the merchant of record, and who handles tax collection/remittance?
4. Is any benefit tied to payment that could be called a "paid advantage"? (Policy stance needed.)

### 7.3 Questions for counsel

1. Characterisation of voluntary support vs. sale of digital content for consumer and tax purposes.
2. VAT/sales tax, invoicing and record-keeping duties; any money-transmission/registration implications, especially for crypto receipts.
3. Right-of-withdrawal rules for digital content, and required pre-contract information.
4. Sanctions/AML/KYC obligations at the owner's volume and jurisdiction.
5. Required disclosures for crypto payments and volatility.

---

## 8. Refunds, Chargebacks and Disputes Policy (**inactive**)

Linked decision: `FINANCE-REFUND-AND-DISPUTE-POLICY` (**Proposed**; refund windows pending owner/legal review).

### 8.1 Facts to reflect (repository)

- Full/partial refunds and provider disputes reverse ledger recognition and **non-destructively** revoke entitlements; profile/portfolio/UGC data is never deleted by a refund. An entitlement still backed by another active grant is not revoked.
- Crypto refunds require an externally verified treasury transaction hash after independent human approval.

### 8.2 Questions for owner

1. Refund window length and conditions (for example full refund within N days if no entitlement has been used)?
2. Are partial refunds ever offered for milestone/cosmetic bundles already granted?
3. Policy for chargebacks (account action? evidence submitted by staff?) and for repeated disputes.
4. Handling of refunds for banned users.
5. Crypto refund practice (network fees, rate used, time limits).

### 8.3 Questions for counsel

1. Statutory refund/cooling-off rights per region and their waiver conditions for digital content.
2. Consumer-notice wording for non-refundable items and for refund-and-revoke consequences.
3. Whether refunded-then-banned scenarios conflict with local law.

---

## 9. Cross-document consistency checklist (for counsel + owner)

| Topic | Must be consistent across | Source of truth to confirm |
|---|---|---|
| Minimum age 16 and 16–17 protections | ToS, Privacy, Age Policy, Community Standards | `AGE_ASSURANCE_ARCHITECTURE.md`, `CHILD_SAFETY.md` |
| Server-side moderation disclosure | Privacy, Moderation Policy, ToS | `MODERATION_POLICY.md`, `MODERATION_EVALUATION_REPORT.md` |
| Retention periods | Privacy, `DATA_PROCESSING_INVENTORY.md`, runbooks | `DECISION_REGISTER.md` retention rows (all Unset) |
| Sub-processors | Privacy, `DATA_PROCESSING_INVENTORY.md` | Actually contracted vendors only |
| Logs/audit description | Privacy, ToS | No claim of immutability (`FINAL_SECURITY_AUDIT.md` SA-005) |
| Payments | ToS, Refund Policy, Privacy | Remain unpublished until activation gate G15 |
| Invite-only launch | ToS, registration copy | `CONTROLLED_LAUNCH_PLAN.md` |
| Contact / abuse / DSR addresses | All | `[CONTACT]` — Unset |

## 10. Status

| Item | State |
|---|---|
| Terms of Service | **Draft outline + questions only** |
| Privacy Policy | **Draft outline + questions only** |
| Community Standards | **Draft outline + questions only** |
| Age Policy | **Draft outline + questions only** |
| Moderation Policy (public) | **Draft outline + questions only** |
| Payments Policy | **Inactive; scoping questions only** |
| Refunds Policy | **Inactive; scoping questions only** |
| Counsel review | **Not started** |
| Publication | **Prohibited until counsel-approved and owner-recorded** |
