# Child Safety Architecture

## Scope

Platform is **16+**. Users aged **16–17 are minors**. There is no under-16 product mode. There is no NSFW/adult section.

Child safety is a launch blocker, not a post-launch enhancement.

## Age assurance

- Collect date of birth at registration
- Server-side eligibility calculation (not client checkbox alone)
- Store `age_band`: `adult` | `minor_16_17`
- Additional assurance provider: **unset** (Decision Register `AGE-ASSURANCE-PROVIDER`)
- Misrepresentation signals feed risk/ban-evasion systems

## Protective defaults for minors

Applied at account creation and enforced server-side:

- Stronger profile privacy defaults
- Restricted search-engine indexing
- No public exact birth date
- No public precise location
- Restricted public social-handle visibility
- Default exclusion from public promotional showcases (landing Top Supporters / New Members): **provisional default = consenting adults only**
- More restrictive messaging defaults

## Adult ↔ minor communication

**Policy unset — launch blocker.** Provisional engineering stance until owner+legal approve:

- No unrestricted unsolicited adult → minor messaging by default
- Friend requirement and/or explicit minor opt-in gates for adult contact
- Off-platform contact solicitation (Instagram/TikTok/Discord) more restricted for minors
- Rate limits + priority reporting for grooming indicators

Final policy must be recorded in Decision Register before Phase 8 public messaging launch.

## Discovery & promotion

- Age-targeted discovery protections
- Showcase eligibility excludes minors by default (provisional)
- Layout/profile public promotion respects privacy + age band

## Reporting & incidents

- Priority child-safety report category
- Critical incident pathway for grooming/exploitation
- Immediate protect + quarantine + restrict harmful actors
- Preserve evidence lawfully
- Escalate to competent authorities where legally required
- Do **not** auto-send unverified AI accusations to authorities
- Suspected CSAM: specialist detection/reporting — not general-purpose AI

## Product prohibitions

- No sexual content involving minors (zero tolerance)
- No features that incentivise contacting strangers/minors for XP
- No adult content communities
- Safety, privacy, and reporting never locked behind levels or Pro Supporter

## Testing requirements

See [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md) — minor default privacy, adult→minor DM gates, showcase exclusion, report priority.
