# Original Master Specification (Immutable)

> **Status:** Immutable requirements source. Do not edit for convenience.
> **Provenance:** Extracted verbatim from the owner's original Phase 0 project prompt (conversation transcript).
> Curated overview remains in `MASTER_SPECIFICATION.md`. Traceability IDs in `REQUIREMENTS_CATALOGUE.md`.

---

# PROJECT MASTER SPECIFICATION
## Retro Social Networking Platform

## 1. Project objective

We are developing a comprehensive, independent social networking platform inspired by the original MySpace, SpaceHey and the social internet of approximately 2003–2009.

The objective is not to create a direct clone of SpaceHey, nor is it to create another modern social networking application resembling Instagram, Facebook, Discord or X.

We want to bring back an internet centred around:

- Personal identity.
- Creative freedom.
- Customisable personal websites and profiles.
- Genuine friendships.
- Interest-based communities.
- Traditional internet forums.
- Chronological social feeds.
- Personal expression.
- Community contributions.
- Collectible achievements.
- Nostalgia.
- Online belonging.

The platform must combine authentic early-2000s visual design with modern engineering, performance, security, accessibility, responsive design and comprehensive trust-and-safety infrastructure.

The platform is strictly for users aged 16 and above.

Safety, particularly the protection of minors, is a fundamental architectural requirement and must never be treated as an optional feature that can be implemented after launch.

The final platform name, domain and branding have not yet been established. Do not hardcode placeholder branding throughout the application. Implement a central branding configuration.

---

# 2. DEVELOPMENT INSTRUCTIONS

Before writing production code, enter Plan Mode.

Review the existing repository, if one exists, and determine:

- Current project architecture.
- Existing frameworks and dependencies.
- Existing functionality.
- Database infrastructure.
- Authentication infrastructure.
- Deployment configuration.
- Existing security measures.
- Existing design assets.
- Potential technical debt.
- Missing infrastructure.
- Security risks.
- Scalability limitations.

If this is an empty repository, propose an appropriate production-grade architecture.

Do not immediately generate the entire application as a single implementation.

Create a comprehensive development roadmap divided into independently testable phases.

The initial planning deliverables must include:

1. Product requirements document.
2. System architecture.
3. Technology stack recommendations.
4. Database schema.
5. Authentication architecture.
6. Authorization and permissions model.
7. API architecture.
8. Real-time messaging architecture.
9. Moderation architecture.
10. Security threat model.
11. Profile customisation architecture.
12. Administrative dashboard architecture.
13. Subscription and entitlement architecture.
14. Infrastructure and deployment plan.
15. Testing strategy.
16. Design system.
17. Implementation milestones.
18. Estimated infrastructure costs.
19. Identified risks and unresolved decisions.
20. Production launch requirements.

Do not make irreversible architectural decisions without documenting their implications.

Do not silently omit difficult requirements.

Do not implement placeholder buttons, simulated security systems or fake moderation functionality and present them as complete.

Every feature must eventually have a functional frontend, backend, authorization layer, validation, persistence, error handling and appropriate tests.

---

# 3. OVERALL DESIGN DIRECTION

## 3.1 Visual identity

The visual direction is approximately:

- 80% authentic early-2000s social networking website.
- 20% refined visual craftsmanship.

The platform must look like an exceptionally well-designed website from approximately 2005, rebuilt using modern technology.

Do not create a modern SaaS dashboard with a retro skin.

Do not create an excessively decorated Y2K gaming website.

We previously explored a heavily decorated Frutiger Aero-inspired design with landscapes, glitter, butterflies, giant logos and highly saturated colours. That direction was rejected for being excessively busy.

The default platform interface should be relatively neutral, organised and clean. Users' individual profiles are where extensive creative expression should occur.

## 3.2 Default visual characteristics

Use:

- White and light-grey backgrounds.
- Classic blue navigation bars.
- Darker blue primary headers.
- Subtle blue gradients.
- Rectangular panels.
- Thin decorative borders.
- Compact, readable typography.
- Tasteful bevelled buttons.
- Small colourful retro icons.
- Traditional blue hyperlinks.
- Underlined links where appropriate.
- Clearly separated content sections.
- Compact forms.
- Traditional tables.
- Classic numbered pagination.
- Small status indicators.
- Subtle shadows.
- Restrained metallic effects.
- Carefully considered information density.

Avoid:

- Excessive rounded cards.
- Pill-shaped navigation everywhere.
- Generic modern dashboard designs.
- Huge empty spaces.
- Excessive glassmorphism.
- Excessive gradients.
- Giant decorative logos.
- Glitter covering the interface.
- Overly saturated pink and purple panels.
- Excessive neon.
- Large illustrated landscapes behind every page.
- Generic monochrome outline icons as the entire visual identity.
- Unnecessary animations.
- Modern social media designs that erase the retro identity.

## 3.3 Typography

Explore appropriate typography inspired by classic web interfaces.

Potential fonts include Arial, Verdana, Tahoma and suitable licensed alternatives.

Typography must remain highly readable.

Use consistent font sizes, hierarchy and spacing across the platform.

Avoid using pixel fonts for long-form content or important accessibility-related text.

## 3.4 Iconography

Develop a coherent custom retro icon system.

Icons should take inspiration from classic desktop applications, MSN Messenger, Windows XP-era software and early web applications without directly copying protected assets.

Examples include:

- Mail envelopes.
- Yellow folders.
- Green friend-add icons.
- Red report flags.
- Golden stars.
- Speech bubbles.
- Desktop computers.
- Magnifying glasses.
- Globes.
- Small trophies.
- Metallic medals.
- Classic user silhouettes.
- Decorative pixel graphics.

Icons should be colourful, recognisable and appropriately sized.

## 3.5 Responsive design

The entire platform must be fully responsive.

Support:

- Desktop.
- Laptop.
- Tablet.
- Mobile web browsers.

Desktop should preserve the classic multi-column website structure.

Mobile should intelligently stack content, collapse secondary navigation and adapt tables without losing the retro visual identity.

Do not simply shrink the desktop website until it becomes unreadable.

Do not replace the entire mobile design with a generic modern social networking interface.

Support touch interactions, accessible controls and appropriate mobile performance.

---

# 4. GLOBAL NAVIGATION

Implement a classic horizontal navigation bar.

The primary navigation should accommodate:

- Home.
- Browse.
- Search.
- Messages.
- Blog.
- Bulletins.
- Forums.
- Groups.
- Layouts.
- Leaderboards.
- Favorites.
- Invite.
- Supporters.
- About.

Additional pages may be accessible through account menus or secondary navigation.

The navigation should use classic retro styling with clearly identifiable active states.

Desktop navigation should remain horizontal.

Mobile navigation may use a compact expandable menu or responsive navigation structure.

Global navigation must remain protected from user-generated HTML and CSS.

Users must never be able to hide, impersonate, reposition or interfere with platform-level navigation through profile customisation.

---

# 5. PUBLIC LANDING PAGE

The landing page must be welcoming, clean, nostalgic and visually organised.

Do not use the previously rejected excessively decorative Frutiger Aero concept as the final design.

## 5.1 Landing page structure

The required order is:

1. Platform header and navigation.
2. Top Pro Supporters showcase.
3. Main welcome and platform introduction.
4. New Members showcase.
5. Additional platform information.
6. Footer.

## 5.2 Header

Include:

- Platform logo.
- Platform slogan.
- Login access.
- Registration access.
- Navigation.
- Appropriate account controls for authenticated users.

Use restrained retro styling.

## 5.3 Top Pro Supporters showcase

This section must appear at the top of the landing page, immediately beneath the header/navigation.

Display exactly five eligible Pro Supporters.

Use a five-person horizontal grid on desktop.

Each entry should display:

- Profile picture.
- Username.
- Leaderboard position.
- Current level.
- Rank.
- Pro Supporter indicator.
- Link to the user's profile.

The selection must be based on the actual Pro Supporters leaderboard.

It is not a random selection.

It is not based on money spent.

It is not based on subscription duration.

Rank supporters by their progression level and total XP, using deterministic tie-breaking.

Visual treatment:

- Position 1: subtle gold retro panel.
- Position 2: subtle silver retro panel.
- Position 3: subtle bronze retro panel.
- Positions 4 and 5: standard retro panels.

The metallic styling must remain tasteful.

Include a View More button.

Clicking View More must redirect to the Pro Supporters leaderboard.

Only eligible active subscribers can appear.

Suspended, terminated, restricted, unapproved or otherwise ineligible profiles must not appear.

Public promotion must respect privacy settings, age-related safety restrictions and explicit showcase eligibility.

Do not fabricate profiles if fewer than five eligible users exist.

## 5.4 Main welcome section

Introduce the platform and explain its purpose.

Include:

- Registration call to action.
- Login access.
- Explanation of customisable profiles.
- Explanation of communities and forums.
- Explanation of creative freedom.
- Explanation of levels and achievements.
- Explanation of the platform's independent community identity.

The section should feel like a classic social networking website introduction rather than a modern startup landing page.

## 5.5 New Members showcase

Display exactly three eligible new members when sufficient eligible accounts exist.

This section must not contain a View More button.

Its purpose is to give new users exposure without requiring a paid subscription.

Eligibility should require:

- Recently created account.
- Verified email.
- Non-default profile picture.
- Completed biography.
- Meaningfully configured profile.
- Approved profile content.
- Successful anti-bot checks.
- No active disqualifying punishments.
- Appropriate privacy and showcase consent.

Do not promote empty accounts or default profiles.

Use a fair rotation system so that eligible newcomers receive opportunities for exposure.

The exact new-member eligibility window and rotation interval should be configurable through the administrator dashboard.

A seven-day eligibility window may be proposed as an initial default but must not be treated as a final product decision.

Public showcase safeguards for minors must be established before launch. The recommended default is to limit public promotional placements to consenting adults.

---

# 6. AUTHENTICATION AND ACCOUNT SYSTEM

Implement a secure production-grade authentication system.

Support:

- Registration.
- Login.
- Logout.
- Email verification.
- Password reset.
- Account recovery.
- Session management.
- Device/session visibility.
- Optional user two-factor authentication.
- Mandatory administrator multi-factor authentication.
- Secure account deletion.
- Account suspension.
- Account termination.
- Account restoration.
- Appeals access.

Registration should collect only information necessary for legitimate platform operation and safety.

Potential fields:

- Username.
- Display name.
- Email address.
- Password.
- Date of birth.
- Acceptance of terms.
- Acceptance of community standards.
- Acceptance of privacy policy.

Do not require legal names without a documented legitimate need.

The platform is strictly 16+.

Implement appropriate age-assurance mechanisms and age-related safeguards.

Do not rely exclusively on an easily bypassed client-side age checkbox.

## 6.1 Password security

Passwords must never be:

- Stored in plaintext.
- Stored using reversible encryption.
- Displayed in the administrator dashboard.
- Included in application logs.
- Included in analytics.
- Included in moderation exports.
- Sent through email.
- Accessible to staff.

Use a modern password hashing implementation such as Argon2id or an appropriately configured equivalent.

Use unique salts and secure password reset mechanisms.

Administrators may see account security metadata, such as the last password change date, but never the actual password.

## 6.2 Session security

Implement:

- Secure session cookies.
- Appropriate SameSite policies.
- HttpOnly cookies.
- Secure transport.
- Session expiration.
- Session revocation.
- Refresh-token rotation where applicable.
- Protection against session fixation.
- Protection against session hijacking.
- Device/session management.
- Immediate revocation following suspension or termination.

Account restrictions must be enforced by the backend and must not depend on the frontend.

---

# 7. USER PROFILES

Profiles are one of the platform's most important features.

Every user should be able to create a unique personal space inspired by classic MySpace profiles.

## 7.1 Core profile information

Support:

- Username.
- Display name.
- Profile picture.
- Optional profile banner.
- Biography.
- Mood.
- Personal quote.
- Interests.
- Hobbies.
- Music interests.
- Movie interests.
- Television interests.
- Book interests.
- Gaming interests.
- Membership date.
- Level.
- Rank.
- Achievement showcase.
- Pro Supporter badge.
- Approved official account badges.
- Friends.
- Featured friends.
- Blog entries.
- Forum topics.
- Profile guestbook.
- Optional profile view counter.
- Privacy-controlled online status.
- Privacy-controlled last online status.

Sensitive information must never be publicly exposed.

Do not publicly display IP addresses, email addresses, exact locations, dates of birth or other private account information.

## 7.2 Contact panel

Every profile must include a classic MySpace-inspired contact panel.

Include:

- Add to Friends.
- Add to Favorites.
- Send Message.
- Instant Message.
- Share Profile.
- Invite to Group.
- Block User.
- Report User.

Use small colourful retro icons.

The contact panel should be visually recognisable and consistently accessible.

All actions must respect:

- Account permissions.
- Privacy settings.
- Age-related communication restrictions.
- Existing blocks.
- Account punishments.
- Rate limits.
- Community invitation permissions.

Users must not be able to remove or obscure Report User or Block User through custom CSS.

## 7.3 Social promotion

Profiles may contain dedicated fields for:

- Instagram.
- TikTok.
- Discord handle.

Instagram and TikTok may be represented as validated links to supported official destinations.

Discord is a handle only.

Do not permit Discord invitation links.

Do not permit arbitrary external website links.

All social fields must be moderated and subject to privacy and age-related safety controls.

---

# 8. FRIENDS AND SOCIAL CONNECTIONS

Implement:

- Friend requests.
- Accept friend request.
- Reject friend request.
- Cancel outgoing request.
- Remove friend.
- Block user.
- Unblock user.
- Favorite profiles.
- Featured friends.
- Friend list.
- Mutual friends where permitted.
- Privacy-controlled online indicators.

Include a classic Top Friends-style profile section.

Users should be able to select and reorder their featured friends.

Friend requests must be rate-limited.

Prevent:

- Mass friend-request spam.
- Automated friend farming.
- Repeated unwanted contact.
- Contact after blocking.
- Abuse of friend requests to bypass message restrictions.

---

# 9. PROFILE CUSTOMISATION STUDIO

This is a core differentiating feature.

The platform must provide both advanced HTML/CSS customisation and a visual section-based editor.

The visual editor should behave more like the Shopify theme customiser than Canva.

Do not create an unrestricted free-position canvas.

Users should be able to add sections, add subsections, reorder blocks, change styling and configure content within defined layout boundaries.

## 9.1 Editor modes

Implement three interconnected modes:

1. Visual editor.
2. HTML and CSS editor.
3. Live preview.

All modes must operate on the same underlying profile document.

## 9.2 Editor appearance

The editor itself must look retro.

Take inspiration from classic desktop design applications and early website builders.

Use:

- Compact toolbars.
- Classic tabs.
- Small colourful icons.
- Bevelled buttons.
- Rectangular property panels.
- Traditional colour pickers.
- Pattern selection windows.
- Background selection windows.
- Section trees.
- Clearly separated settings panels.

Do not use a generic modern SaaS editor appearance.

## 9.3 Fixed profile sections

Certain sections have designated positions and protected functionality.

These include:

- Core profile information.
- Profile picture.
- Contact panel.
- Friends section.
- Official account badges.
- Block and report controls.
- Platform navigation.
- Safety notices.

Users may style supported aspects of these sections but cannot remove essential functionality or compromise the layout's safety.

## 9.4 Custom sections

Users should be able to add, remove, duplicate and reorder custom sections.

Support:

- Rich text.
- Headings.
- Images.
- Approved GIFs.
- Photo galleries.
- Quotes.
- Interest lists.
- Tables.
- Columns.
- Nested subsections.
- Dividers.
- Decorative borders.
- Pixel artwork.
- Stamps.
- Blinkies.
- Achievement showcases.
- Social handle components.
- Custom HTML sections.
- Approved media components.

Each section should support configurable:

- Background.
- Text colour.
- Typography.
- Border.
- Padding.
- Margin.
- Alignment.
- Width within permitted boundaries.
- Background pattern.
- Approved animations.
- Decorative graphics.

## 9.5 Drag-and-drop

Implement structured drag-and-drop.

Users must be able to:

- Reorder sections.
- Reorder blocks within sections.
- Move supported blocks between compatible sections.
- Add subsections.
- Duplicate sections.
- Remove sections.
- Collapse and expand sections in the editor.

Use clearly defined drop zones.

Do not permit arbitrary positioning that can cover protected interface elements.

Provide keyboard-accessible alternatives to drag-and-drop.

## 9.6 HTML and CSS synchronisation

Visual changes must generate corresponding HTML and CSS.

Supported changes made through the code editor must be reflected in the visual editor.

Use a structured internal document model rather than relying on fragile string replacement.

The architecture should support:

- Section identifiers.
- Block identifiers.
- Component attributes.
- Style properties.
- Nested structures.
- Custom markup.
- Scoped CSS.
- Versioning.
- Serialization.
- Import.
- Export.

Arbitrary HTML and CSS cannot always be translated losslessly into structured visual components.

Preserve unsupported but safe custom markup inside dedicated custom-code blocks.

Do not silently delete a user's work.

Clearly explain compatibility limitations.

## 9.7 Code editor functionality

Include:

- Syntax highlighting.
- Line numbers.
- Automatic indentation.
- Autocomplete.
- Search and replace.
- Undo and redo.
- Formatting.
- Validation.
- Error highlighting.
- HTML editing.
- CSS editing.
- Import.
- Export.
- Live preview.
- Save draft.
- Publish.

## 9.8 Profile versioning

Support:

- Autosave.
- Draft profiles.
- Published profiles.
- Version history.
- Previous approved designs.
- Restore previous design.
- Duplicate design.
- Saved personal layouts.
- Desktop preview.
- Tablet preview.
- Mobile preview.
- Default-layout viewing mode.
- Reduced-motion viewing mode.

Editing a draft must not immediately modify the public profile.

Only approved published versions should be visible publicly.

---

# 10. HTML AND CSS SECURITY

This requirement is non-negotiable.

Users must have significant creative freedom without gaining the ability to execute malicious code, collect information or interfere with the platform.

Do not rely exclusively on regular expressions.

Do not rely exclusively on AI.

Use proper HTML and CSS parsers, deterministic validation and a carefully defined allowlist.

## 10.1 Prohibited capabilities

Block:

- JavaScript.
- Executable scripts.
- Inline event handlers.
- Malicious redirects.
- Credential collection.
- Phishing forms.
- Unapproved iframes.
- Unapproved embeds.
- External tracking pixels.
- Arbitrary external network requests.
- Unsafe CSS imports.
- Malicious SVG content.
- Obfuscated executable code.
- Access to authentication cookies.
- Access to private account information.
- Access to administrator APIs.
- Fake platform login interfaces.
- Fake official staff badges.
- Interface overlays impersonating platform controls.
- Attempts to hide reporting or blocking controls.
- Excessive resource consumption.
- Browser performance abuse.
- Prohibited content hidden in markup or styling.

## 10.2 Rendering isolation

Propose a robust isolated rendering architecture.

Consider:

- Sandboxed rendering.
- Separate untrusted-content origins.
- Strict Content Security Policy.
- Scoped styles.
- Restricted network access.
- Safe asset hosting.
- Controlled communication between rendering contexts.
- No access to privileged authentication data.
- Resource limits.
- DOM isolation.
- Sanitized output.

User-generated code must never be rendered directly in a privileged administrator application context.

Administrative previews must use the same or stronger isolation.

## 10.3 Validation workflow

When a user attempts to save or publish a profile:

1. Parse the HTML.
2. Parse the CSS.
3. Validate supported elements and properties.
4. Validate attributes.
5. Validate asset references.
6. Detect unsafe structures.
7. Detect prohibited text.
8. Moderate referenced media.
9. Render in an isolated environment.
10. Analyse the rendered design.
11. Perform accessibility and performance checks.
12. Approve or reject.

If unsafe code is found, prevent publication.

Provide an understandable error identifying the affected line or component.

Accidentally importing unsupported code should not automatically constitute a punishable offence.

Deliberate malicious activity must be evaluated under the platform's enforcement policy.

---

# 11. PUBLIC CREATIVE ASSET LIBRARY

Provide a large public library of creative assets integrated into the Profile Customisation Studio.

The majority of assets must be available free of charge.

Include:

- Solid colours.
- Colour palettes.
- Gradients.
- Backgrounds.
- Seamless patterns.
- Textures.
- Wallpapers.
- Decorative borders.
- Dividers.
- Pixel artwork.
- Stamps.
- Blinkies.
- Animated decorations.
- Custom cursors.
- Licensed fonts.
- Emoticons.
- Stickers.
- Retro icons.
- Profile frames.
- Decorative buttons.
- Approved animations.

Users should be able to browse, search, filter, preview, favorite and apply assets.

Assets must be hosted securely by the platform.

Do not allow arbitrary third-party assets to make network requests from a visitor's browser.

All assets must be appropriately licensed.

## 11.1 Exclusive supporter assets

Pro Supporters should receive access to additional rare and exclusive cosmetic assets.

Examples:

- Exclusive backgrounds.
- Rare patterns.
- Special borders.
- Metallic profile frames.
- Exclusive stamps.
- Decorative supporter graphics.
- Special cursor collections.

The exact rarity system and collection names remain configurable.

The free experience must remain fully functional and creatively satisfying.

Do not place essential profile customisation behind a subscription.

---

# 12. LAYOUTS LIBRARY

Users must be able to create complete profile layout templates and publish them to a public Layouts page.

This is inspired by SpaceHey's layout-sharing ecosystem but should be more functional and integrated.

## 12.1 Layout listings

Each published layout should include:

- Layout title.
- Description.
- Creator.
- Creator profile link.
- Preview screenshots.
- Categories.
- Tags.
- HTML source.
- CSS source.
- Application count.
- Publication date.
- Last updated date.
- Version.
- Favorites.
- Comments.
- Report button.
- Apply Layout button.
- Preview Layout button.

Ratings may be added if appropriate.

## 12.2 One-click application

When a user clicks Apply Layout:

1. Create a backup of their current design.
2. Copy the selected layout into their profile editor.
3. Preserve their account information.
4. Preserve friends.
5. Preserve achievements.
6. Preserve social handles.
7. Preserve appropriate personal content.
8. Display a preview.
9. Allow further editing.
10. Run security and moderation checks.
11. Publish after approval.

Applying a layout creates an independent copy.

Changes made by the original creator must not unexpectedly modify profiles using older versions.

Support optional version updates.

## 12.3 Layout source access

Users must be able to view and copy approved HTML and CSS.

They must be able to customise applied layouts.

They must also be able to import compatible layouts from external sources such as SpaceHey.

Implement a compatibility layer for supported legacy selectors and structures where practical.

Do not promise universal SpaceHey compatibility.

Provide clear import warnings.

Respect intellectual property and licensing requirements.

## 12.4 Layout submission review

When a creator submits a layout:

- Create a pending submission.
- Keep it inaccessible to the public.
- Run deterministic code security checks.
- Moderate text.
- Moderate all media.
- Analyse the complete rendered design.
- Check mobile compatibility.
- Check resource consumption.
- Perform secondary AI analysis where necessary.

Layouts that pass mandatory checks may be automatically approved.

Uncertain submissions must enter the administrator review queue.

Rejected submissions must include an appropriate reason.

Every submission must appear in the administrator dashboard, including automatically approved submissions.

## 12.5 Layout administration

Administrators must be able to:

- Review pending submissions.
- Inspect source code.
- Preview layouts safely.
- Inspect moderation results.
- Approve submissions.
- Reject submissions.
- Provide rejection reasons.
- Remove published layouts.
- Temporarily unpublish layouts.
- Restore layouts.
- Review reported layouts.
- Inspect version history.
- Feature layouts.
- Feature creators.
- Identify affected profiles.
- Investigate malicious template distribution.

## 12.6 Compromised layouts

If a previously approved layout is discovered to contain prohibited material or a security vulnerability:

- Immediately remove it from public discovery.
- Revoke affected unsafe assets.
- Identify affected layout versions.
- Identify affected profiles.
- Quarantine unsafe code.
- Restore affected profiles to safe versions where necessary.
- Notify affected users.
- Preserve appropriate investigation evidence.

Users who innocently applied a previously approved layout must not automatically be punished.

---

# 13. HOME AND SOCIAL FEED

The home feed should operate similarly to early Instagram and traditional social networking websites.

Use a chronological feed as the default.

Do not design the platform around addictive short-form video consumption.

Support:

- Text posts.
- Image posts.
- Approved GIFs.
- Captions.
- Hashtags.
- Comments.
- Replies.
- Likes or retro reactions.
- Favorites.
- Post editing.
- Post deletion.
- Reporting.
- Profile redirection.
- Friend activity.
- Community activity where appropriate.

The feed should feel like a classic social networking dashboard.

Do not introduce an engagement-maximising recommendation algorithm as the default experience.

## 13.1 Hashtags

Users should be able to:

- Add hashtags.
- Click hashtags.
- Search hashtags.
- Discover approved posts under hashtags.

Hashtags must pass the same moderation system.

Prevent abusive, hateful, exploitative and illegal hashtags.

Prevent hashtag spam and manipulation.

## 13.2 Content visibility

Support appropriate visibility settings.

Potential options:

- Public.
- Friends only.
- Private where appropriate.

Privacy defaults for minors must be more protective.

Content must never be exposed through search, feeds, APIs or previews when the requesting user lacks permission.

---

# 14. BLOGS AND BULLETINS

## 14.1 Blogs

Users should be able to create personal long-form blog entries.

Support:

- Title.
- Rich text.
- Approved images.
- Categories.
- Tags.
- Publication date.
- Comments.
- Reactions.
- Favorites.
- Editing.
- Deletion.
- Reporting.
- Privacy settings.

Blog entries should be accessible from the user's profile.

## 14.2 Bulletins

Bulletins are short community or friend announcements inspired by classic MySpace.

Support:

- Short text announcements.
- Approved images.
- Friend visibility.
- Appropriate expiration options.
- Replies where enabled.
- Reporting.

All blogs and bulletins must use the universal moderation and link-filtering infrastructure.

---

# 15. FORUMS

Implement a traditional internet forum system.

The design must resemble an early-2000s discussion board.

Use:

- Classic category headers.
- Colourful folder icons.
- Compact tables.
- Topic counts.
- Reply counts.
- Latest activity.
- User avatars.
- Rank indicators.
- Forum signatures.
- Numbered pagination.
- Quote boxes.
- Traditional reply forms.

Do not design forums as another modern social feed.

## 15.1 Forum categories

Use the following proposed initial category structure.

Community and Everyday Life:

- General Discussion.
- Introductions and Friends.
- Life and Personal Growth.
- Goals, Plans and Dreams.
- Helping Each Other.
- Relationships and Friendships.

Creativity and Entertainment:

- Art and Photography.
- Books and Stories.
- Writing and Poetry.
- Music.
- Movies, TV and Celebrities.
- Gaming.
- Podcasts.

Lifestyle and Interests:

- Fashion and Style.
- Food and Cooking.
- Travel and Places.
- Pets and Animals.
- Automotive.
- Sports and Fitness.

Technology and Nostalgia:

- Web, HTML and CSS.
- Technology and Programming.
- Profile Design and Layouts.
- Retro Internet and Nostalgia.

Education and Discussion:

- School, College and University.
- Jobs, Work and Careers.
- News and Politics.
- Religion and Philosophy.
- Dreams and the Supernatural.

Official Platform Forums:

- Announcements.
- Suggestions and Feedback.
- Technical Support.
- Quizzes and Surveys.

Do not include a SpaceHey category.

The proposed categories must be configurable from the administrator dashboard.

## 15.2 Forum functionality

Support:

- Create topic.
- Reply.
- Quote reply.
- Edit.
- Delete.
- Reactions.
- Polls.
- Approved media.
- Moderated signatures.
- Topic subscriptions.
- Favorites.
- Search.
- Pinned topics.
- Locked topics.
- Reporting.
- Profile redirection.
- Pagination.
- Edit history.

Forum signatures and quotes must be moderated.

If offending content is removed, quoted copies must not continue exposing users to it.

## 15.3 Forum moderation

Forums must use exactly the same universal moderation and punishment infrastructure as the rest of the platform.

There are no exceptions for particular categories.

Relationship discussions must not become dating advertisements, sexual solicitation or a means for adults to target minors.

Ordinary political, religious and philosophical discussion should not automatically be classified as hateful merely because of the subject matter.

Actual hate speech and discriminatory abuse remain prohibited.

---

# 16. GROUPS AND COMMUNITIES

Implement interest-based communities.

Users must unlock community creation through legitimate progression and account trust.

Do not allow every newly registered account to immediately create unlimited communities.

The exact level requirement must be configurable.

Eligibility should also consider:

- Account age.
- Verified email.
- Account standing.
- Abuse history.
- Anti-bot checks.
- Relevant trust signals.

## 16.1 Community features

Support:

- Community name.
- Description.
- Banner.
- Avatar.
- Emblem.
- Categories.
- Tags.
- Community rules.
- Member directory.
- Announcements.
- Community posts.
- Discussion boards.
- Group chats.
- Member roles.
- Membership requests.
- Invitations.
- Public/private visibility.
- Reporting.

## 16.2 Community appearance

Groups should feel like traditional online fan clubs and independent communities.

Use the same restrained retro visual language.

Community owners may receive controlled customisation capabilities for:

- Colours.
- Banners.
- Backgrounds.
- Decorative assets.
- Welcome sections.
- Approved layout components.

All customisations must be validated and moderated.

## 16.3 Community permissions

Potential community roles:

- Owner.
- Community administrator.
- Community moderator.
- Member.

Community permissions must never grant platform-level administrative privileges.

Community moderators cannot override platform punishments.

They cannot access private account information, IP addresses or privileged investigation evidence.

## 16.4 Invitations

Support native platform invitations.

Invitations must be:

- Rate-limited.
- Revocable.
- Subject to eligibility checks.
- Subject to block restrictions.
- Subject to age-related safeguards.
- Subject to account punishments.

Use controlled internal invitation components rather than allowing arbitrary pasted invitation URLs.

---

# 17. MESSAGING SYSTEM

Implement secure real-time private and group messaging.

The visual experience should take inspiration from classic MSN Messenger and early web messaging systems.

Use:

- Compact conversation lists.
- Traditional message windows.
- Profile avatars.
- Online indicators.
- Retro emoticons.
- Clear timestamps.
- Classic conversation headers.
- Unread indicators.

## 17.1 Messaging functionality

Support:

- Private conversations.
- Group conversations.
- Approved image attachments.
- Approved GIFs.
- Message replies.
- Message reporting.
- User blocking.
- Conversation muting.
- Unread counts.
- Message notifications.
- Appropriate typing indicators.
- Privacy-controlled read receipts.

## 17.2 Messaging safety

All messages and attachments must pass the universal moderation infrastructure.

Implement pre-delivery screening wherever practical.

Do not expose unapproved media through thumbnails or previews.

If prohibited content is detected after delivery, immediately quarantine it and propagate the removal to participants.

## 17.3 Message encryption

Encrypt messages in transit using secure transport.

Encrypt stored messages and attachments at rest.

Use appropriate key management and access controls.

Because the platform requires server-side moderation, do not falsely advertise end-to-end encryption.

Clearly disclose that automated systems and appropriately authorized personnel may process or access content for legitimate safety, security and legal purposes.

## 17.4 Administrator investigations

Provide an authorized conversation investigation interface.

Administrators with the appropriate trust-and-safety permissions must be able to investigate reported private messages and group conversations.

Support:

- Direct navigation to reported messages.
- Relevant surrounding conversation context.
- Participant information.
- Message timestamps.
- Moderation decisions.
- Quarantined content references.
- Related reports.
- Relevant account history.
- Evidence preservation.
- Enforcement actions.

Access to private communications must be purpose-limited, case-based and audited.

Do not implement unrestricted, invisible browsing of private conversations by ordinary staff.

Sensitive investigations require appropriate permissions and documented reasons.

---

# 18. UNIVERSAL LINK POLICY

The platform has a strict link policy.

Allowed user-posted links:

- Validated official Instagram destinations.
- Validated official TikTok destinations.
- Explicitly approved official pages belonging to our platform.

Do not allow arbitrary external links.

Do not allow pasted user-generated internal profile or community URLs in ordinary content unless explicitly authorized by platform policy.

Native platform navigation must continue functioning.

Examples include:

- Clicking usernames.
- Opening profiles.
- Opening forums.
- Opening layout listings.
- Opening native community invitations.

Discord handles are permitted only through approved profile fields and applicable safety controls.

Discord invitation URLs are prohibited.

Other prohibited links include:

- Telegram links.
- YouTube links.
- Personal websites.
- URL shorteners.
- Unapproved file-hosting links.
- Unapproved invitation links.
- Unapproved external media.
- Arbitrary external domains.

## 18.1 Link validation

Do not merely check whether a URL contains the text Instagram or TikTok.

Use proper URL parsing and destination validation.

Protect against:

- Misleading domains.
- Unicode domain confusion.
- Encoded URLs.
- Redirect abuse.
- URL shorteners.
- Hidden links.
- Links embedded in HTML.
- Links embedded in CSS.
- Links embedded in images.
- QR codes.
- Attempts to disguise external destinations.

Even permitted Instagram and TikTok links remain subject to content moderation.

Do not automatically trust content because it originates from an allowed domain.

Apply additional off-platform contact protections for minors.

---

# 19. UNIVERSAL MODERATION ENGINE

This is one of the most important systems in the entire platform.

There must be one central moderation architecture shared across all services.

Do not create separate inconsistent punishment logic for each feature.

The moderation engine must cover:

- Private messages.
- Group messages.
- Posts.
- Comments.
- Replies.
- Captions.
- Hashtags.
- Usernames.
- Display names.
- Biographies.
- Profile pictures.
- Profile banners.
- Profile designs.
- HTML.
- CSS.
- Layout templates.
- Layout descriptions.
- Forums.
- Forum signatures.
- Blogs.
- Bulletins.
- Community names.
- Community descriptions.
- Community images.
- Community posts.
- Community chats.
- Uploaded assets.
- GIFs.
- Image text.
- Other user-generated content.

## 19.1 Platform age requirement

The platform is strictly 16+.

Users aged 16 and 17 are minors.

The platform is not an adult-content platform.

There must be no NSFW communities, hidden adult sections or optional adult-content modes.

The platform must maintain strict protection against:

- Sexual exploitation.
- Grooming.
- Sexual solicitation.
- Doxxing.
- Extortion.
- Hate speech.
- Harassment.
- Illegal activity.
- Harmful off-platform recruitment.

## 19.2 Allowed ordinary profanity

Normal swear words are permitted.

Examples include:

- Fuck.
- Shit.
- Bitch.

The existence of profanity alone must not automatically trigger punishment.

Context determines whether language constitutes bullying, harassment, discriminatory abuse or another prohibited activity.

The platform should not feel unnecessarily censored.

## 19.3 Moderate offences

Moderate offences include:

- Bullying.
- Targeted personal attacks.
- Repeated hostile behaviour.
- Other non-critical harassment.

These offences generally result in progressive temporary mutes according to the configurable punishment policy.

Severe or coordinated harassment may be escalated.

## 19.4 Critical offences

The previous high-risk classification has been removed.

The following offences are classified as critical:

- NSFW content.
- Sexually explicit discussions.
- Sexually explicit imagery.
- Hate speech.
- Discriminatory abuse.
- Sexual harassment.
- Doxxing.
- Threats to dox.
- Malicious solicitation of private information.
- Extortion.
- Blackmail.
- Credible violent threats.
- Grooming.
- Child exploitation.
- Illegal drug distribution.
- Criminal recruitment.
- Malicious coordinated abuse.
- Other serious illegal activities.

Critical classification determines the urgency of the response.

It does not mean every critical offence receives an identical punishment.

Depending on the offence and evidence, enforcement may include:

- Immediate content removal.
- Long temporary mute.
- Temporary suspension.
- Emergency account restriction.
- Permanent termination.
- Investigation.
- Appropriate legal reporting.

Doxxing is explicitly a critical offence.

Confirmed severe exploitation, malicious doxxing, extortion and other serious offences must be handled with appropriate escalation.

## 19.5 Contextual interpretation

The moderation system must distinguish actual prohibited conduct from:

- Reporting abuse.
- Seeking help.
- Discussing online safety.
- Educational discussion.
- Legitimate news discussion.
- Quoting content for authorized reporting.
- Innocent words containing similar character sequences.
- Ordinary profanity.
- Non-sexual medical or safety-related discussion.

Do not punish users simply for mentioning an offence while reporting it.

---

# 20. TEXT FILTERING INFRASTRUCTURE

Implement an advanced configurable filtering engine.

The owner will provide additional word lists, phrases and moderation dictionaries later.

Do not hardcode all moderation rules into application source files.

Build a dedicated Filtering System section in the administrator dashboard.

## 20.1 Filter rule structure

Each rule should support:

- Unique identifier.
- Category.
- Language.
- Pattern.
- Matching strategy.
- Severity.
- Confidence.
- Enforcement recommendation.
- Context requirements.
- Exceptions.
- Enabled/disabled state.
- Creation date.
- Modification date.
- Author.
- Version.
- Audit history.

## 20.2 Dictionary imports

Support importing owner-provided dictionaries.

The import system should:

- Identify duplicates.
- Identify overlapping rules.
- Normalize formatting.
- Detect conflicting classifications.
- Preserve the original imported data.
- Produce an import summary.
- Allow review before activation.
- Support rollback.

Do not invent a supposedly exhaustive dictionary of every illegal activity or slang term.

Language evolves continuously.

The system must support ongoing updates and contextual classification.

## 20.3 Filter evasion resistance

The moderation engine should account for common classes of text obfuscation.

Include appropriate handling of:

- Unicode normalization.
- Visually confusable characters.
- Zero-width characters.
- Unusual whitespace.
- Character repetition.
- Case variations.
- Symbols inserted between characters.
- Emoji substitutions.
- Common spelling variations.
- Encoded text.
- Text embedded in images.
- Mixed-language content.

Use a normalized analysis representation while preserving the original content for authorized review.

Avoid overly aggressive normalization that causes innocent text to be misclassified.

## 20.4 Rule testing

Administrators must be able to test filtering rules against controlled examples before deployment.

Support:

- Dry-run mode.
- Test datasets.
- False-positive evaluation.
- Rule conflict detection.
- Rule version history.
- Rollback.
- Gradual deployment where appropriate.

Do not activate newly imported punishment rules without validation.

---

# 21. IMAGE AND MULTIMODAL MODERATION

Implement automated moderation for images and other supported visual content.

This applies to:

- Profile pictures.
- Banners.
- Posts.
- Comments.
- Private messages.
- Group messages.
- Forum attachments.
- Community images.
- Layout assets.
- Layout screenshots.
- GIFs.
- Rendered profile designs.

## 21.1 Primary detection

Use appropriate specialized moderation classifiers and deterministic checks.

Evaluate for:

- Explicit sexual imagery.
- Prohibited nudity.
- Sexual exploitation indicators.
- Hate symbols in relevant context.
- Graphic violence.
- Doxxing-related information.
- Threatening content.
- Prohibited criminal promotion.
- Harmful text embedded in images.
- Malicious links.
- QR codes.
- Other platform policy violations.

Use OCR where necessary to extract text from images.

Process animated media appropriately rather than analysing only the first frame.

## 21.2 Secondary AI analysis

Implement an integrated AI moderation layer for uncertain cases and reported content.

If primary detection misses prohibited content and a user reports it, the secondary AI system should assess the relevant material and context.

The AI should produce structured results including:

- Relevant policy category.
- Severity.
- Confidence.
- Reasoning summary.
- Recommended content action.
- Recommended account action.
- Need for human review.

Do not allow the AI model to directly execute privileged administrative actions.

A deterministic enforcement service must validate and apply permitted actions.

Treat user-generated content as untrusted input.

Prevent prompt injection through text, images, HTML and other submitted material.

## 21.3 Human review

Uncertain cases and consequential permanent account actions require appropriate authorized human review.

Critical suspected content may be immediately quarantined before review.

Do not wait for human review before protecting users from credible harmful exposure.

Do not send suspected child sexual abuse material to arbitrary general-purpose AI services.

Use legally appropriate specialist detection, evidence handling and reporting procedures.

---

# 22. CONTENT QUARANTINE AND REMOVAL

When a credible prohibited-content violation is detected, the content must immediately become inaccessible to ordinary users.

The objective is to minimize exposure.

Do not merely attach a warning label while leaving harmful material publicly visible.

## 22.1 Pre-publication moderation

Where practical, content should be screened before publication or delivery.

Possible states:

- Draft.
- Pending moderation.
- Approved.
- Published.
- Quarantined.
- Rejected.
- Removed.
- Restored.

Unapproved media must not receive publicly accessible storage URLs.

## 22.2 Post-publication removal

If harmful content is discovered after publication:

- Quarantine it immediately.
- Revoke public media access.
- Remove it from feeds.
- Remove it from search results.
- Remove it from profile pages.
- Remove it from conversation views.
- Remove it from notification previews.
- Remove or redact quoted copies.
- Invalidate appropriate caches.
- Propagate removal through real-time events.
- Prevent access through direct API requests.
- Prevent access through original media URLs where technically possible.

Previously downloaded copies outside the platform cannot be remotely erased. Do not claim otherwise.

## 22.3 Safe fallbacks

When a profile picture is removed, use a default avatar.

When a banner is removed, use a safe default banner.

When a profile design is removed, restore the last approved safe version.

When a community image is removed, use an approved default.

When a layout is compromised, quarantine affected versions and restore safe alternatives where appropriate.

## 22.4 Evidence preservation

Public removal is different from evidence destruction.

Preserve necessary investigation evidence securely and lawfully.

Evidence must have:

- Restricted access.
- Encryption.
- Retention policies.
- Access logs.
- Integrity verification.
- Case association.
- Legal-hold support where appropriate.

Do not unnecessarily duplicate illegal material.

Special categories of illegal content require specialist handling.

---

# 23. CENTRAL PUNISHMENT SYSTEM

Implement a universal account enforcement service.

A punishment received anywhere on the platform must apply consistently across all relevant services.

## 23.1 Punishment types

Support:

- Warning.
- Temporary mute.
- Extended mute.
- Emergency restriction.
- Temporary suspension.
- Permanent termination.
- Account restoration.
- Punishment reversal.

The exact punishment durations and escalation thresholds must be configurable.

The owner will finalize the detailed punishment matrix.

Do not invent permanent default durations without documenting them.

## 23.2 Mute behaviour

A muted user must not be able to:

- Send private messages.
- Send group messages.
- Create posts.
- Comment.
- Reply.
- Create forum topics.
- Reply to forums.
- Publish blogs.
- Publish bulletins.
- Publish profile changes.
- Submit layouts.
- Create communities.
- Send invitations.
- Perform other restricted social interactions.

Muted users may retain permitted read-only access.

They must retain access to punishment information, safety controls and appeals.

## 23.3 Suspension behaviour

A suspended user must lose normal account access for the suspension period.

They must still be able to access a dedicated restricted punishment and appeals interface.

Suspension must revoke active sessions.

Enforcement must occur at the backend.

When the suspension expires, eligible access must be restored automatically.

Administrators must be able to manually lift or adjust suspensions with an appropriate reason.

## 23.4 Permanent termination

Permanent termination must revoke account access.

The account should enter a securely controlled terminated state rather than immediately destroying all recoverable profile information.

Preserve approved profile designs and other appropriate account data for the applicable appeal and retention period.

Do not retain all account information indefinitely without a lawful purpose.

## 23.5 Enforcement consistency

Use a centralized source of truth for account status.

Every relevant API must check account permissions.

Do not rely solely on cached frontend state.

Implement real-time account restriction propagation.

Ensure punishment expiration is reliable.

Use idempotent enforcement operations.

Prevent duplicate punishments caused by repeated events or retries.

Use authoritative server timestamps.

Test concurrent enforcement and restoration operations.

---

# 24. IP LOGGING, DEVICE SECURITY AND BAN EVASION

Implement accurate, privacy-conscious security logging.

The objective is to investigate abuse and reduce account restriction evasion.

## 24.1 IP logging

Record appropriate security events with:

- Observed IP address.
- Timestamp.
- Account identifier.
- Session identifier.
- Relevant request identifier.
- Trusted proxy metadata.
- Approximate country or region where justified.
- Relevant security outcome.

Only trust forwarded IP headers from explicitly trusted infrastructure.

Prevent clients from spoofing recorded IP addresses through arbitrary request headers.

Support IPv4 and IPv6.

Do not claim that an IP address identifies an individual with certainty.

## 24.2 Device and session signals

Use appropriate security signals to identify suspicious account creation and ban evasion.

Consider:

- Session identifiers.
- Secure device tokens.
- Account history.
- Verified account identifiers.
- Abuse patterns.
- Network reputation.
- Relevant device characteristics.
- Registration behaviour.

Avoid invasive tracking beyond legitimate security needs.

## 24.3 Ban evasion

When an account is suspended or terminated, evaluate subsequent suspicious registrations and login attempts.

Use a risk-based system.

Support temporary network restrictions, device restrictions and account restrictions where justified.

Do not permanently ban every person sharing a household, school, workplace, mobile carrier or public network solely because they share an IP address.

IP geolocation is approximate and must not be represented as an exact physical location.

Use multiple signals and authorized review for consequential linked-account enforcement.

Legitimate users must have an appeal or recovery path.

---

# 25. REPORTING SYSTEM

Users must be able to report:

- Users.
- Profiles.
- Profile pictures.
- Profile designs.
- Posts.
- Comments.
- Messages.
- Group conversations.
- Communities.
- Forum topics.
- Forum replies.
- Blogs.
- Bulletins.
- Layouts.
- Assets.

## 25.1 Report interface

On desktop, provide appropriate hover or contextual menu actions.

On mobile, provide accessible menus and touch-friendly report actions.

Include:

- Report category.
- Optional explanation.
- Relevant content reference.
- Submission confirmation.

Do not require users to download, reproduce or redistribute harmful material to submit a report.

## 25.2 Report categories

Support configurable categories such as:

- Bullying.
- Harassment.
- NSFW content.
- Hate speech.
- Doxxing.
- Threats.
- Extortion.
- Grooming.
- Child safety.
- Illegal activity.
- Spam.
- Impersonation.
- Malicious code.
- Other.

## 25.3 Administrator report handling

Reports must appear in a central moderation queue.

Administrators must be able to:

- Open a report.
- View the relevant content safely.
- Navigate directly to the reported message or item.
- View relevant context.
- View the reported account.
- Inspect previous moderation history.
- Review AI results.
- Review filter results.
- Apply enforcement.
- Dismiss invalid reports.
- Escalate cases.
- Record decisions.

Protect reporter identity from the reported user.

Prevent malicious mass-reporting and coordinated false reports.

---

# 26. PUNISHMENT NOTIFICATIONS

When a punishment is applied, notify the user through:

- Email.
- In-platform notification.
- Restricted account notice where applicable.

Include:

- Punishment type.
- Relevant policy category.
- Reason.
- Start time.
- End time where applicable.
- Affected functionality.
- Appeal availability.
- Case reference.

Provide appropriate evidence or a safe description of the violation.

Do not reproduce illegal imagery, exposed private information or other harmful content in email notifications.

Sensitive evidence must be handled through a controlled interface where legally appropriate.

Notifications must accurately reflect the enforcement decision.

Do not send contradictory or duplicate punishment notices.

---

# 27. APPEALS SYSTEM

Users must be able to appeal punishments.

This includes:

- Mutes.
- Suspensions.
- Terminations.
- Removed content.
- Rejected layouts where appropriate.
- Other moderation decisions.

## 27.1 Appeal submission

Allow users to submit:

- Relevant case.
- Explanation.
- Supporting information where appropriate.

Prevent appeal spam while preserving meaningful access to appeals.

## 27.2 Administrator appeals department

Administrators must be able to:

- View pending appeals.
- Inspect the original punishment.
- Inspect relevant evidence.
- Review moderation history.
- Review AI decisions.
- Review the user's explanation.
- Accept appeals.
- Reject appeals.
- Provide reasons.
- Modify punishments.
- Remove punishments.
- Restore accounts.
- Restore appropriate content.
- Restore profile designs.

## 27.3 Account reinstatement

If a user was wrongfully terminated, restore their account where retained data and applicable policies permit.

Preserve and restore appropriate:

- Profile design.
- Profile information.
- Friends.
- Achievements.
- Level.
- XP.
- Saved layouts.
- Subscription entitlements.
- Eligible content.

Do not restore content independently confirmed to violate platform rules.

Record the original enforcement decision and its reversal in the audit history.

---

# 28. CHILD SAFETY AND MINOR PROTECTION

Because users aged 16 and 17 are permitted, implement a dedicated child-safety architecture.

Do not treat minors as ordinary adult accounts.

Propose appropriate safeguards including:

- More protective profile privacy defaults.
- Restricted unsolicited adult-to-minor messaging.
- Restrictions on off-platform contact solicitation.
- Protection against age-targeted user discovery.
- No public exact birth dates.
- No public precise locations.
- Restrictions on public social handle visibility.
- Appropriate public showcase restrictions.
- Restricted search-engine indexing.
- Priority child-safety reporting.
- Effective blocking.
- Age-assurance measures.
- Protection against account age misrepresentation.

The exact adult-to-minor communication policy must be established before launch.

Do not enable unrestricted unsolicited adult-to-minor messaging by default.

## 28.1 Serious incidents

When credible grooming, exploitation or other serious illegal activity is detected:

- Protect the affected user.
- Immediately restrict relevant harmful activity.
- Quarantine offending content.
- Create a critical investigation case.
- Notify authorized trust-and-safety personnel.
- Preserve necessary evidence lawfully.
- Escalate to competent authorities where legally required or appropriate.

Do not automatically send unverified AI accusations to authorities.

Implement documented incident response and specialist review procedures.

---

# 29. LEVELING AND XP SYSTEM

Implement a platform-wide progression system.

Users should earn XP through legitimate community participation.

Potential eligible activities:

- Completing their profile.
- Publishing approved posts.
- Participating meaningfully in forums.
- Contributing approved layouts.
- Participating in communities.
- Completing achievements.
- Other positive platform contributions.

Do not reward users simply for spending excessive time online.

Do not reward spam.

Do not reward sending large numbers of messages.

Do not create incentives to contact strangers or minors.

## 29.1 XP architecture

Implement:

- Central XP ledger.
- Unique event identifiers.
- Idempotent reward processing.
- Configurable reward rules.
- Daily activity caps where appropriate.
- Duplicate event prevention.
- Anti-farming detection.
- Administrative correction.
- Audit history.
- Deterministic level calculation.

Do not allow clients to directly assign XP.

All XP must originate from verified server-side events.

## 29.2 Levels and ranks

Each user should have:

- Current level.
- Total XP.
- Current rank.
- Progress toward next level.
- Achievement history.

Rank names and level thresholds must be configurable.

Potential rank names can be inspired by classic internet culture, but do not finalize them without approval.

## 29.3 Feature unlocks

Certain privileges may unlock through progression.

Examples:

- Community creation.
- Additional cosmetic rewards.
- Special achievement decorations.
- Other approved community privileges.

Do not make essential safety features, privacy features or reporting dependent on levels.

---

# 30. ACHIEVEMENTS

Implement collectible retro achievements.

Achievements should resemble classic online game medals, pixel badges and internet collectibles.

Potential categories:

- Profile customisation.
- Community contributions.
- Forum participation.
- Layout creation.
- Creative milestones.
- Account anniversaries.
- Positive community participation.
- Special platform events.

Achievements should include:

- Name.
- Description.
- Icon.
- Unlock conditions.
- Unlock date.
- Rarity where applicable.
- Display eligibility.

Users should be able to showcase selected achievements on their profiles.

Administrators must be able to create, modify, disable and review achievements.

Avoid achievements that encourage unsafe contact, compulsive activity or spam.

---

# 31. LEADERBOARDS

Implement a dedicated Leaderboards page.

There must be two primary leaderboards:

1. General Community Leaderboard.
2. Pro Supporters Leaderboard.

Both should resemble classic early-2000s online gaming rankings.

Do not design them as modern esports dashboards.

## 31.1 General leaderboard

Include eligible users regardless of subscription status.

Rank by progression level and total XP.

Display:

- Position.
- Profile picture.
- Username.
- Level.
- Rank.
- XP.
- Appropriate badges.
- Profile link.

## 31.2 Pro Supporters leaderboard

Include eligible active Pro Supporters only.

Use the same level and XP ranking logic.

Do not rank by:

- Subscription spending.
- Subscription duration.
- Donations.
- Purchase volume.

The top five eligible users from this leaderboard populate the landing page's Top Pro Supporters showcase.

## 31.3 Visual design

Position 1:

- Subtle gold panel.
- Tasteful metallic border.
- Classic gold medal or trophy.

Position 2:

- Subtle silver panel.
- Tasteful metallic border.
- Classic silver medal.

Position 3:

- Subtle bronze panel.
- Tasteful metallic border.
- Classic bronze medal.

Other positions use standard retro table rows or panels.

Avoid excessive visual effects.

## 31.4 Additional functionality

Support:

- Pagination.
- User search.
- Current user's position.
- Profile redirection.
- Appropriate privacy opt-out.
- Anti-manipulation checks.
- Configurable eligibility.
- Potential weekly and monthly XP rankings.

The primary ranking remains lifetime progression.

Weekly and monthly rankings are optional additions and must use actual period-specific XP rather than simulated calculations.

---

# 32. PRO SUPPORTERS

Implement a paid membership called Pro Supporter.

The subscription exists to support the independent platform and provide additional cosmetic and promotional benefits.

## 32.1 Benefits

Confirmed benefits:

- Official Pro Supporter badge.
- Access to exclusive rare cosmetic assets.
- Access to exclusive backgrounds and patterns.
- Eligibility for the Pro Supporters leaderboard.
- Eligibility for the top-five landing page promotion.

Potential additional benefits:

- Additional saved layout slots.
- Exclusive decorative frames.
- Special cosmetic collections.

Additional benefits remain subject to approval.

## 32.2 Free experience

Free users must retain:

- Profile customisation.
- HTML and CSS editing.
- Visual editor.
- Public creative asset library.
- Layout publishing.
- Layout application.
- Forums.
- Messaging.
- Groups subject to eligibility.
- Levels.
- Achievements.
- General leaderboard.
- Reporting.
- Privacy and safety controls.

## 32.3 Subscription infrastructure

Implement:

- Subscription creation.
- Renewal.
- Cancellation.
- Expiration.
- Payment failure handling.
- Entitlement management.
- Refund handling.
- Billing history.
- Secure payment-provider integration.
- Verified webhook processing.
- Idempotent payment events.

Do not store raw payment-card details.

Subscription pricing has not been finalized.

## 32.4 Expiration

When a subscription expires:

- Remove active supporter status.
- Remove supporter leaderboard eligibility.
- Remove landing page promotional eligibility.
- Preserve level.
- Preserve XP.
- Preserve achievements.
- Preserve general leaderboard position.

Define a fair policy for previously applied exclusive assets before launch.

## 32.5 No moderation privileges

Pro Supporters must never receive:

- Moderation immunity.
- Reduced punishments.
- Access to private user data.
- Staff authority.
- Bypass of safety restrictions.
- Bypass of link restrictions.
- Bypass of anti-abuse protections.

---

# 33. ADMINISTRATOR DASHBOARD

Build a comprehensive private administrator dashboard.

The public website's retro design is mandatory. The administrator dashboard may prioritize operational clarity, security and information density while maintaining a coherent visual identity.

The dashboard must be a real operational control centre.

Do not implement it as a collection of non-functional analytics cards.

## 33.1 Main departments

Include:

1. Overview.
2. User Management.
3. Staff Management.
4. Creator Accounts.
5. Moderation.
6. Reports.
7. Critical Incidents.
8. Punishments.
9. Appeals.
10. Conversation Investigations.
11. Filtering System.
12. AI Moderation.
13. Forums Management.
14. Groups Management.
15. Layouts Management.
16. Creative Asset Library.
17. Posts and Content Management.
18. Achievements.
19. Levels and XP.
20. Leaderboards.
21. Pro Supporters.
22. Landing Page Management.
23. Analytics.
24. User Tracking and Security.
25. SEO.
26. Business Management.
27. Billing and Revenue.
28. Notifications.
29. Platform Configuration.
30. Central Logs.

## 33.2 Administrator overview

Display genuine operational information such as:

- Registered accounts.
- Active users.
- New registrations.
- Active subscribers.
- Pending reports.
- Critical incidents.
- Pending appeals.
- Active punishments.
- Pending layout submissions.
- Moderation queue health.
- System health.
- Infrastructure alerts.
- Security alerts.

Do not use fabricated metrics in production.

---

# 34. USER MANAGEMENT

Authorized administrators must be able to search and inspect accounts.

Support search by appropriate identifiers, such as:

- Username.
- User ID.
- Email.
- Relevant case ID.
- Authorized security identifiers.

## 34.1 User account information

Depending on permissions, display:

- Account identifier.
- Username.
- Display name.
- Email.
- Verification status.
- Account creation date.
- Age eligibility status.
- Last online timestamp.
- Account status.
- Level.
- Rank.
- XP.
- Achievements.
- Subscription status.
- Profile information.
- Profile design history.
- Relevant security events.
- Relevant session information.
- Relevant IP history.
- Approximate geolocation where justified.
- Punishment history.
- Report history.
- Appeal history.

Never display readable passwords.

Sensitive information must require appropriate permissions and access logging.

## 34.2 Administrative actions

Support:

- Edit appropriate account information.
- Remove prohibited profile content.
- Restore approved profile designs.
- Apply mute.
- Apply suspension.
- Apply emergency restriction.
- Terminate account.
- Lift punishment.
- Restore account.
- Revoke sessions.
- Require password reset.
- Review linked abuse signals.
- Adjust XP with an audit reason.
- Review subscription entitlements.

Consequential actions must require confirmation and appropriate authorization.

---

# 35. STAFF AND CREATOR ACCOUNTS

Implement role-based access control.

Potential platform roles:

- Owner.
- Super Administrator.
- Administrator.
- Trust and Safety Lead.
- Moderator.
- Support Agent.
- Business Analyst.
- Content Manager.
- Official Creator.
- Regular User.

These roles are proposed and must be refined into a permission matrix.

## 35.1 Staff account creation

Authorized administrators must be able to:

- Invite staff.
- Assign roles.
- Assign granular permissions.
- Revoke access.
- Suspend staff accounts.
- Review staff activity.
- Review active sessions.
- Require multi-factor authentication.

Do not allow staff to create accounts with known permanent passwords.

Use secure invitation and onboarding flows.

## 35.2 Creator accounts

Support official creator accounts for platform promotion.

Creators may receive:

- Official creator badge.
- Appropriate promotional tools.
- Profile management.
- Approved campaign functionality.

Creator accounts must not automatically receive access to moderation or private user information.

## 35.3 Official badges

Official badges must be generated by trusted platform components.

Users must not be able to impersonate staff or official creators through custom HTML, CSS or images.

---

# 36. FILTERING SYSTEM ADMINISTRATION

Provide a dedicated Filtering System page.

Support:

- Word dictionaries.
- Phrase dictionaries.
- Pattern rules.
- Link allowlists.
- Language categories.
- Offence categories.
- Severity configuration.
- Rule exceptions.
- Rule imports.
- Rule testing.
- Rule history.
- Rule activation.
- Rule rollback.
- False-positive review.
- Detection statistics.

The owner will provide additional filter lists later.

Build the infrastructure so new rules can be introduced without redeploying the entire platform.

Changes to punishment-related rules must be versioned and audited.

---

# 37. CRITICAL INCIDENT MANAGEMENT

Create a dedicated incident-management system.

Critical incidents must be clearly distinguishable from ordinary moderation reports.

Each incident should include:

- Incident identifier.
- Severity.
- Relevant policy category.
- Detection source.
- Affected accounts.
- Relevant content references.
- Evidence status.
- Content visibility status.
- Account restriction status.
- Assigned reviewer.
- Timeline.
- Review notes.
- Escalation status.
- Legal reporting status where applicable.

Support:

- Immediate internal alerts.
- Assignment.
- Escalation.
- Investigation.
- Resolution.
- Reopening.
- Authorized evidence export.
- Legal-hold procedures.
- Audit history.

Sensitive incident alerts must not reproduce harmful content in ordinary email or push notifications.

---

# 38. CENTRAL LOGS

Implement a dedicated Logs tab.

Logs must be structured, searchable and appropriately protected.

Categories should include:

- Authentication logs.
- Security logs.
- Registration logs.
- Session logs.
- Administrative action logs.
- Moderation logs.
- Punishment logs.
- Appeal logs.
- Filter modification logs.
- AI moderation logs.
- Layout approval logs.
- Content removal logs.
- Subscription logs.
- Payment event logs.
- Infrastructure logs.
- API error logs.
- Rate-limit logs.
- Incident logs.
- Evidence access logs.

Support filtering by:

- Date.
- Event type.
- Severity.
- User ID.
- Administrator ID.
- Case ID.
- Request ID.
- Relevant service.

Do not log passwords, raw authentication tokens, payment-card information or unnecessary private message content.

Use appropriate retention policies.

Protect audit logs from unauthorized modification.

Consider tamper-evident audit storage for sensitive administrative actions.

---

# 39. BUSINESS ANALYTICS

Create a dedicated analytics and business management department.

The owner must be able to understand platform growth, engagement, retention and subscription performance.

## 39.1 User analytics

Track appropriate aggregated metrics including:

- Registrations.
- Verified registrations.
- Daily active users.
- Weekly active users.
- Monthly active users.
- New user activation.
- Profile completion.
- Retention.
- Churn.
- Returning users.
- Community participation.
- Forum participation.
- Layout creation.
- Layout applications.
- Feature adoption.

## 39.2 Subscription analytics

Track:

- Active subscribers.
- New subscriptions.
- Renewals.
- Cancellations.
- Expirations.
- Monthly recurring revenue.
- Annual recurring revenue where applicable.
- Refunds.
- Payment failures.
- Conversion rate.
- Subscription churn.
- Revenue trends.

## 39.3 Marketing analytics

Support privacy-conscious measurement of:

- Referral sources.
- Campaign attribution.
- Landing page conversion.
- Registration conversion.
- Profile activation.
- Subscription conversion.
- Approved creator campaigns.

Do not implement invasive surveillance or sell personal data.

Do not expose private communications in ordinary business analytics.

Keep security investigation data separate from general analytics.

---

# 40. SEO MANAGEMENT

Create an SEO department within the administrator dashboard.

Support:

- Page titles.
- Meta descriptions.
- Canonical URLs.
- Open Graph metadata.
- Sitemap generation.
- Robots configuration.
- Indexing controls.
- Public page previews.
- Search performance integration where appropriate.
- Broken link detection.
- Structured data where appropriate.

Public indexing must respect privacy settings.

Do not index:

- Private profiles.
- Private messages.
- Private communities.
- Quarantined content.
- Suspended content.
- Administrator pages.
- Sensitive account information.
- Minor profiles where restricted by policy.

SEO must never override safety or privacy controls.

---

# 41. NOTIFICATIONS

Implement a unified notification system.

Support:

- Friend requests.
- Accepted requests.
- Messages.
- Replies.
- Comments.
- Mentions.
- Community invitations.
- Forum subscriptions.
- Layout approval.
- Layout rejection.
- Achievement unlocks.
- Level increases.
- Subscription events.
- Punishment notices.
- Appeal decisions.
- Safety notifications.
- Official announcements.

Support:

- In-platform notifications.
- Email notifications.
- Web push notifications where appropriate and consented to.

Provide notification preferences.

Prevent notification spam.

Do not expose harmful or private content through notification previews.

---

# 42. ANTI-BOT AND ANTI-SPAM SYSTEMS

The platform must not become overrun with bots.

Implement layered protections.

Consider:

- Email verification.
- Risk-based challenges.
- Registration rate limits.
- Login rate limits.
- Behavioural abuse detection.
- Network reputation.
- Suspicious account clustering.
- Duplicate content detection.
- Spam classification.
- Honeypot fields where appropriate.
- Verified server-side interaction events.
- Account trust levels.
- Feature restrictions for new suspicious accounts.

Avoid unnecessarily challenging legitimate users.

Prevent:

- Automated registrations.
- Credential stuffing.
- Friend-request spam.
- Message spam.
- Forum spam.
- Community spam.
- Layout spam.
- Report spam.
- XP farming.
- Reaction farming.
- Promotional abuse.

No anti-bot system is perfect. Design for ongoing detection and adaptation.

---

# 43. RATE LIMITING

Rate limiting is a mandatory platform-wide infrastructure requirement.

Implement distributed rate limiting.

Use appropriate atomic counters and expiration mechanisms.

Rate limits should consider:

- Account.
- Session.
- Network.
- Endpoint.
- Action.
- Account trust.
- Abuse risk.

Apply limits to:

- Registration.
- Login.
- Password reset.
- Email verification.
- Friend requests.
- Messages.
- Group messages.
- Posts.
- Comments.
- Forum topics.
- Forum replies.
- Reports.
- Invitations.
- Community creation.
- Layout submissions.
- Asset uploads.
- Search.
- Profile views where appropriate.
- Administrative endpoints.

Do not rely exclusively on IP-based rate limits.

Support:

- Burst limits.
- Sustained limits.
- Progressive restrictions.
- Configurable thresholds.
- Appropriate retry responses.
- Security logging.
- Monitoring.

The exact production limits must be proposed and tested.

---

# 44. DDOS AND INFRASTRUCTURE SECURITY

The platform must be protected against denial-of-service attacks and infrastructure abuse.

Propose a layered architecture including:

- CDN.
- Web Application Firewall.
- DDoS mitigation provider.
- Origin protection.
- Reverse proxy.
- Distributed rate limiting.
- Request size limits.
- Connection limits.
- Upload limits.
- Timeouts.
- Queue protection.
- Database connection limits.
- Resource quotas.
- Infrastructure monitoring.
- Alerting.

Consider Cloudflare or a suitable equivalent.

Do not expose the application origin unnecessarily.

Ensure administrative services receive stronger access controls.

Protect expensive endpoints such as:

- Search.
- Image processing.
- AI moderation.
- Layout rendering.
- File uploads.
- Real-time messaging.
- Authentication.

Design for graceful degradation during attacks.

Do not promise that the platform is impossible to take offline.

---

# 45. APPLICATION SECURITY

Implement a secure development lifecycle.

Address:

- Cross-site scripting.
- Cross-site request forgery.
- SQL injection.
- Server-side request forgery.
- Broken access control.
- Insecure direct object references.
- Session vulnerabilities.
- File upload vulnerabilities.
- Malicious SVG files.
- Path traversal.
- Dependency vulnerabilities.
- Credential stuffing.
- Account enumeration.
- Privilege escalation.
- Mass assignment.
- Webhook forgery.
- Race conditions.
- Cache poisoning.
- Prompt injection.
- Sensitive data exposure.

Use:

- Parameterized database queries.
- Server-side validation.
- Explicit authorization.
- Secure defaults.
- Least privilege.
- Secrets management.
- Dependency scanning.
- Static analysis.
- Security headers.
- Appropriate encryption.
- Audited administrative access.

Never place secrets in frontend code.

Never trust client-provided account roles, XP, subscription status or punishment state.

---

# 46. MEDIA STORAGE AND PROCESSING

Implement secure media storage.

Uploaded media should enter a private quarantine area before approval.

Support:

- File type validation.
- File size validation.
- Content inspection.
- Malware scanning where appropriate.
- Image decoding and re-encoding.
- Metadata removal.
- Moderation.
- Thumbnail generation after approval.
- Secure storage.
- Controlled delivery.
- Revocation.

Do not trust file extensions.

Remove unnecessary EXIF metadata, particularly location information.

Use separate storage policies for public approved assets and restricted investigation evidence.

Do not allow rejected uploads to remain publicly accessible.

---

# 47. PRIVACY AND DATA PROTECTION

The platform must make a clear commitment not to sell personal user data.

Implement this commitment technically and operationally.

Do not build advertising-data resale infrastructure.

The privacy policy must accurately explain:

- Information collected.
- Purpose of collection.
- Security logging.
- Automated moderation.
- AI moderation.
- Authorized human review.
- Data retention.
- Account deletion.
- User rights.
- Legal disclosures.
- Subscription processing.
- Relevant service providers.

Do not claim that private communications are inaccessible to the platform when server-side moderation is implemented.

Use data minimization.

Collect and retain only information necessary for legitimate purposes.

Provide appropriate mechanisms for:

- Access requests.
- Data export.
- Account deletion.
- Privacy preferences.
- Consent management.
- Correction requests.
- Retention enforcement.

Assess applicable GDPR, child-safety, platform regulation and other jurisdiction-specific obligations before launch.

The owner must obtain appropriate legal review.

---

# 48. PROPOSED TECHNICAL ARCHITECTURE

Evaluate an architecture suitable for a solo or small-team bootstrapped platform.

Avoid unnecessary microservice complexity at the beginning.

A modular monolith with independently scalable background workers may be an appropriate initial approach.

Evaluate the following technologies or suitable alternatives:

- TypeScript.
- React.
- Next.js or another appropriate web framework.
- A structured backend framework.
- PostgreSQL.
- Redis.
- S3-compatible object storage.
- Background job queues.
- WebSockets or equivalent real-time transport.
- CDN and WAF.
- Secure transactional email provider.
- Subscription payment provider.
- Specialized moderation services.
- Integrated AI moderation provider.
- OpenTelemetry or equivalent observability.

Do not select a stack merely because it is fashionable.

Explain:

- Why each technology is appropriate.
- Expected infrastructure cost.
- Maintenance burden.
- Security implications.
- Scaling path.
- Vendor dependencies.
- Alternatives.

## 48.1 Architectural modules

Separate the application into clearly defined modules:

- Identity.
- Accounts.
- Profiles.
- Profile Rendering.
- Profile Editor.
- Friends.
- Feed.
- Posts.
- Comments.
- Messaging.
- Forums.
- Communities.
- Layouts.
- Assets.
- Search.
- Progression.
- Achievements.
- Leaderboards.
- Subscriptions.
- Moderation.
- Enforcement.
- Reports.
- Appeals.
- Incidents.
- Administration.
- Analytics.
- Notifications.
- Audit Logging.
- Security.

Each module must have clearly defined responsibilities.

Avoid tightly coupling every feature directly to every other feature.

---

# 49. DATABASE DESIGN

Create a comprehensive relational schema.

Potential entities include:

- Users.
- UserProfiles.
- UserPrivacySettings.
- UserRoles.
- Permissions.
- RolePermissions.
- Sessions.
- SecurityEvents.
- DeviceSessions.
- FriendRequests.
- Friendships.
- Blocks.
- Favorites.
- ProfileDocuments.
- ProfileVersions.
- ProfileSections.
- ProfileAssets.
- Layouts.
- LayoutVersions.
- LayoutSubmissions.
- LayoutApplications.
- CreativeAssets.
- AssetCollections.
- Posts.
- Comments.
- Reactions.
- Hashtags.
- PostHashtags.
- Blogs.
- Bulletins.
- Conversations.
- ConversationMembers.
- Messages.
- MessageAttachments.
- Communities.
- CommunityMembers.
- CommunityRoles.
- CommunityInvitations.
- ForumCategories.
- ForumTopics.
- ForumReplies.
- ForumSubscriptions.
- XPEvents.
- UserProgression.
- Achievements.
- UserAchievements.
- Subscriptions.
- Entitlements.
- PaymentEvents.
- Reports.
- ModerationCases.
- ModerationDecisions.
- FilterRules.
- FilterRuleVersions.
- FilterMatches.
- Punishments.
- Appeals.
- CriticalIncidents.
- EvidenceReferences.
- Notifications.
- AuditLogs.
- PlatformSettings.

This is an initial conceptual list, not a finalized schema.

Normalize appropriately.

Define:

- Primary keys.
- Foreign keys.
- Unique constraints.
- Indexes.
- Lifecycle states.
- Retention requirements.
- Authorization boundaries.
- Transaction requirements.
- Deletion behaviour.

Use migrations.

Do not store unrelated application state in unstructured JSON merely to avoid proper schema design.

Structured JSON may be appropriate for versioned profile documents and other justified use cases.

---

# 50. REAL-TIME SYSTEMS

Use real-time infrastructure where necessary.

Support:

- Message delivery.
- Message removal.
- Group conversation updates.
- Unread counts.
- Notifications.
- Account restriction updates.
- Session revocation.
- Relevant moderation events.
- Appropriate online status updates.

Real-time events must respect authorization.

Users must never subscribe to another user's private events without permission.

Implement:

- Reconnection.
- Event ordering where necessary.
- Idempotency.
- Duplicate event handling.
- Backpressure.
- Connection limits.
- Reliable state reconciliation.

Do not assume WebSocket delivery alone guarantees consistency.

---

# 51. PERFORMANCE AND SCALABILITY

The website should feel fast even though it has a nostalgic visual appearance.

Implement:

- Efficient database queries.
- Appropriate indexes.
- Pagination.
- Image optimization.
- Lazy loading.
- CDN caching.
- Cache invalidation.
- Background processing.
- Query monitoring.
- Efficient real-time subscriptions.
- Appropriate rendering strategies.
- Resource budgets.

Do not load every profile's assets or every conversation message simultaneously.

Prevent custom layouts from consuming excessive CPU, memory or bandwidth.

Design for gradual scaling.

Provide estimated infrastructure requirements for multiple user-growth scenarios.

---

# 52. ACCESSIBILITY

Retro design must not mean inaccessible design.

Support:

- Keyboard navigation.
- Visible focus states.
- Screen-reader compatibility.
- Appropriate semantic HTML.
- Accessible forms.
- Colour contrast.
- Reduced motion.
- Responsive text.
- Accessible error messages.
- Touch-friendly controls.
- Alternative text.
- Default profile viewing mode.

Users must be able to disable problematic custom styling when viewing profiles.

Protected safety controls must remain accessible regardless of profile customisation.

---

# 53. TESTING REQUIREMENTS

Implement comprehensive automated and manual testing.

Include:

- Unit tests.
- Integration tests.
- End-to-end tests.
- Authorization tests.
- Security tests.
- Load tests.
- Accessibility tests.
- Responsive design tests.
- Database migration tests.
- Moderation tests.
- AI evaluation tests.
- Punishment lifecycle tests.
- Subscription tests.
- Real-time messaging tests.
- Profile rendering tests.
- Layout import tests.

## 53.1 Mandatory safety test scenarios

Test that:

- A muted user cannot post through direct API requests.
- A suspended user cannot continue using an existing session.
- A terminated user cannot access normal account functionality.
- Punishments expire correctly.
- Administrators can reverse wrongful punishments.
- Appeals remain accessible.
- Removed messages disappear from authorized conversation views.
- Removed images cannot be retrieved through ordinary media URLs.
- Quarantined content is absent from search.
- Quoted harmful content is removed or redacted.
- Profile CSS cannot hide report controls.
- Profile code cannot access authentication data.
- Malicious layout code cannot execute.
- Unapproved links are rejected.
- Allowed domains cannot be impersonated through misleading URLs.
- Unauthorized users cannot access private conversations.
- Staff cannot access data outside their permissions.
- Passwords never appear in logs or administrative interfaces.
- AI moderation failures do not silently publish high-risk pending content.
- Duplicate moderation events do not produce duplicate punishments.
- XP cannot be assigned by the client.
- Subscription webhooks cannot be forged.
- Innocent users are not automatically terminated solely because of shared IP addresses.

Do not mark a feature complete until its relevant tests pass.

---

# 54. OBSERVABILITY AND OPERATIONS

Implement production monitoring.

Track:

- Application errors.
- API latency.
- Database performance.
- Queue health.
- Moderation backlog.
- AI moderation failures.
- Media processing failures.
- Real-time connection health.
- Security events.
- Authentication failures.
- Rate-limit activity.
- Subscription webhook failures.
- Punishment processing failures.

Implement appropriate alerts.

Do not expose sensitive content through monitoring systems.

Provide:

- Backup strategy.
- Disaster recovery plan.
- Database restoration procedures.
- Incident response procedures.
- Deployment rollback.
- Security incident escalation.
- Operational documentation.

Test backups and restoration.

A backup that has never been restored is not sufficient.

---

# 55. DEVELOPMENT PHASES

Propose a detailed implementation plan based on the following initial sequence.

## Phase 0 — Planning

- Repository analysis.
- Product requirements.
- Architecture.
- Threat model.
- Database design.
- Design system.
- Safety policy.
- Infrastructure planning.

## Phase 1 — Foundation

- Project structure.
- Database.
- Authentication.
- Authorization.
- Security logging.
- Basic administrator access.
- CI/CD.
- Development and staging environments.

## Phase 2 — Safety Infrastructure

- Central moderation architecture.
- Filter rules.
- Content states.
- Quarantine.
- Reports.
- Enforcement.
- Punishments.
- Appeals.
- Audit logging.
- Basic anti-bot systems.

## Phase 3 — Public Website and Profiles

- Landing page.
- Global navigation.
- Registration.
- Login.
- Profiles.
- Contact panels.
- Friends.
- Privacy settings.

## Phase 4 — Profile Studio

- Structured profile documents.
- Visual editor.
- Drag-and-drop.
- HTML/CSS editor.
- Secure renderer.
- Validation.
- Versioning.
- Live preview.

## Phase 5 — Creative Ecosystem

- Public asset library.
- Layout submissions.
- Layout moderation.
- Layout listings.
- One-click application.
- Import/export.
- Administrator layout management.

## Phase 6 — Social Content

- Chronological feed.
- Posts.
- Comments.
- Reactions.
- Hashtags.
- Search.
- Blogs.
- Bulletins.

## Phase 7 — Forums

- Categories.
- Topics.
- Replies.
- Quotes.
- Moderation integration.
- Forum administration.

## Phase 8 — Messaging and Communities

- Private messaging.
- Group messaging.
- Real-time delivery.
- Conversation reporting.
- Community creation.
- Memberships.
- Invitations.
- Community permissions.
- Minor protection.

## Phase 9 — Progression

- XP ledger.
- Levels.
- Ranks.
- Achievements.
- Feature unlocks.
- General leaderboard.
- Anti-farming protections.

## Phase 10 — Pro Supporters

- Payment integration.
- Subscriptions.
- Entitlements.
- Exclusive assets.
- Supporter leaderboard.
- Landing page supporter showcase.
- New member showcase.

## Phase 11 — Administrative Expansion

- Complete moderation dashboard.
- Critical incidents.
- Conversation investigations.
- User management.
- Staff management.
- Creator accounts.
- Business analytics.
- SEO.
- Billing.
- Logs.

## Phase 12 — Production Hardening

- DDoS protection.
- Rate-limit tuning.
- Load testing.
- Security testing.
- Privacy review.
- Legal review.
- Child-safety review.
- Moderation evaluation.
- Accessibility review.
- Backup testing.
- Incident response testing.

## Phase 13 — Controlled Launch

- Internal testing.
- Restricted alpha.
- Moderated beta.
- Bug resolution.
- Infrastructure monitoring.
- Safety evaluation.
- Gradual public rollout.

Do not publicly launch user-generated content, messaging or communities before the required safety infrastructure is operational.

---

# 56. UNRESOLVED PRODUCT DECISIONS

The following items require owner approval or further research:

- Final platform name.
- Domain.
- Final logo.
- Exact branding.
- Final technology stack.
- Hosting provider.
- Payment provider.
- Subscription pricing.
- Exact XP reward amounts.
- Level thresholds.
- Rank names.
- Community creation level.
- Achievement names.
- Asset rarity categories.
- Exact punishment durations.
- Punishment escalation matrix.
- Final filtering dictionaries.
- Moderation providers.
- AI moderation model.
- Age-assurance provider.
- Adult-to-minor communication policy.
- Public promotion eligibility.
- New member rotation interval.
- Data retention schedules.
- Applicable legal reporting procedures.
- Final privacy policy.
- Terms of service.
- Community standards.
- Staff permission matrix.
- Infrastructure budget.

Do not silently treat proposed values as approved decisions.

Maintain a decision register throughout development.

---

# 57. FINAL PRODUCT PRINCIPLES

The platform must be:

- Nostalgic without being outdated.
- Creative without being insecure.
- Expressive without being excessively cluttered.
- Social without being exploitative.
- Customisable without allowing malicious code.
- Accessible without losing its retro identity.
- Strictly moderated without unnecessarily censoring ordinary language.
- Safe for eligible minors.
- Transparent about moderation.
- Respectful of user privacy.
- Independent.
- Sustainable.
- Scalable.
- Secure.

The website's default appearance should be clean and recognisably early-2000s.

The individual profiles should provide the greatest degree of creative expression.

Do not compromise security to achieve visual customisation.

Do not compromise safety to increase engagement.

Do not compromise privacy to increase revenue.

Do not compromise moderation standards for paying subscribers.

---

# 58. YOUR FIRST TASK

Do not start implementing the complete platform yet.

Enter Plan Mode and produce a detailed architecture and implementation proposal based on this entire specification.

Your response must:

1. Confirm your understanding of the product.
2. Identify all major architectural modules.
3. Identify dependencies between features.
4. Recommend a practical technology stack.
5. Explain the security architecture.
6. Explain the moderation architecture.
7. Explain how profile customisation will remain secure.
8. Explain how visual editing and HTML/CSS editing will synchronize.
9. Explain how real-time messaging and account restrictions will work.
10. Propose a database schema.
11. Propose the administrative permission model.
12. Propose a responsive retro design system.
13. Propose a phased implementation roadmap.
14. Identify technical risks.
15. Identify unresolved product decisions.
16. Estimate infrastructure requirements.
17. Identify legal and safety dependencies.
18. Define measurable completion criteria for each phase.

Create a persistent project specification within the repository so future development sessions can reference the same requirements.

Maintain a requirements traceability checklist.

Do not lose requirements between implementation phases.

Do not proceed with major implementation until the architecture and initial development plan have been reviewed and approved.

This is intended to become a genuine production-grade social networking platform, not a demonstration website.
