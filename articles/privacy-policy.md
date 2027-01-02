---
title: 'Privacy Policy'
slug: privacy-policy
post_type: article
---

# Privacy Policy

**Effective Date:** December 13, 2026
**Company:** Voucha, Inc.
**Contact:** team@voucha.ai

This Privacy Policy explains how Voucha, Inc. ("Vouchington," "we," "our," or "us") collects, uses, and protects your information when you use the Vouchington platform.

---

## 1. Information We Collect

### Account Information

When you create an account, we collect:

- **Email address** — used for authentication, notifications, and account recovery
- **Phone number** — optionally provided; used for authentication and account recovery
- **Username and display name** — public-facing identity on the platform
- **Authentication credentials** — we support email one-time passwords, WebAuthn passkeys, and TOTP authenticator apps. One-time codes are stored as SHA-256 hashes and expire after 15 minutes. We do not store passwords.
- **OAuth provider data** — if you sign in via Google, GitHub, Facebook, Apple, X, LinkedIn, Microsoft, or other OAuth providers, we receive a unique identifier and basic profile information (name, email) from that provider. We may also receive an access token to enable features such as friend discovery.

### User-Generated Content

Content you contribute to the platform, including:

- Posts, reviews, experiences, and discussions
- Private audio and video you upload, file type and size, upload status, and file fingerprints for exact copyright matching
- Votes, upvotes, and downvotes you cast
- Follows, bookmarks, and list memberships
- Bio and profile settings

### Usage Data

We collect information about how you use the platform:

- Pages viewed and features used
- Search queries
- Referral links clicked
- Contribution timestamps and activity patterns

### Device and Technical Information

- IP address
- Browser type and version
- Operating system
- Referring URL
- Session identifiers
- User agent strings associated with votes (used for fraud and integrity analysis)

### Vote Integrity Data

To protect the integrity of the platform's trust scoring, we analyze voting patterns for anomalies. This analysis may involve correlating IP addresses across votes to detect coordinated or inauthentic behavior.

### Recently Viewed

We retain a record of content you have recently viewed for up to 30 days to support features like "recently viewed" and personalized feeds.

---

## 2. How We Use Your Information

### Providing the Service

We use your information to operate Vouchington, including:

- Authenticating your identity and maintaining your session
- Displaying your contributions and profile
- Computing trust scores and data aggregates
- Ranking content based on your social graph and trust signals
- Delivering feeds, notifications, and RSS content

### Content Moderation

Vouchington uses automated tools, including OpenAI's API, to help moderate submitted content for policy violations. Automated screening can reject a flagged post and remove a flagged image before a person reviews it. AI agents and human moderators review content after that screening. See [How Moderation Works](./how-moderation-works.md) for the layers of review. Copyright notices follow a separate process, described below. **We use OpenAI solely for moderation purposes. We do not sell your data to AI companies, and your content is not used to train AI models.**

When you run an evaluation with your own API key, Vouchington sends the evaluation instructions and selected public content or custom text to the AI provider you choose under your account with that provider. Your provider’s data handling and billing terms apply.

### Copyright Process

If Vouchington activates its US copyright process, we process the information in copyright notices,
appeals, counter-notices, email correspondence, and supporting evidence to assess and administer a
copyright case. This can include names, contact details, signatures, hosted-use URLs, descriptions
of copyrighted work, the original email, attachments, and correspondence metadata.

A copyright moderator makes every copyright decision. AI tools summarize notices for moderators;
they do not decide. An AI agent screens form notices for spam or obvious invalidity, structures
emailed notices, gives the moderator a recommendation, and may draft a message that a moderator must
approve before it is sent. The agent cannot restrict material, open a case, or send a message on its
own. If we ever let a system restrict material before a moderator reviews it, we will update this
policy first.

When a notice leads to a restriction, the affected poster receives a notice that names the case.
That notice does not include the claimant's contact details or signature. If you submit a US
counter-notice, US law requires us to send it to the original claimant (17 U.S.C. §512(g)(2)(B)).
That copy includes your name, address, telephone number, signature, the material you identified,
and your statements and consent to jurisdiction. The claimant can use it to bring a court action or
Copyright Claims Board proceeding against you.

Accepted case records can be viewed by signed-in members. They show the case identifier, dates,
restriction status, and a timeline of event types and dates. They link to the affected post only
when the viewer could otherwise see that post, and the post shows its author as usual. When a
signed-in member filed the notice and still has a public profile, the record shows that member's
current public profile name and links to their profile. A notice sent by email, or from an account
that has since been deleted, shows no claimant profile. Case records never show the legal name given
in a notice, contact details, signatures, raw email, evidence, moderator rationale, or agent
analysis. Other private case data is restricted to case participants where appropriate and to
authorized staff.

If the GDPR applies to you, we rely on these legal bases for copyright processing:

- **Legal obligation (Article 6(1)(c)):** only for handling notices under EU or Member State law,
  such as Digital Services Act Article 16 and 17 notices and statements of reasons.
- **Legitimate interests (Article 6(1)(f)):** US DMCA notices and counter-notices, protecting rights
  holders, enforcing our Terms of Service, and keeping records for legal process or possible claims.

See [Copyright and the DMCA on Vouchington](./copyright-and-dmca.md) and
[How Copyright Complaints Work](./copyright-complaints.md) for more detail on the copyright process.

### Analytics

We use server-side analytics (Google Tag Manager, server-side configuration) to understand platform usage, improve features, and measure performance. Analytics are only loaded when you grant consent via the cookie banner. We do not use client-side advertising trackers or Google AdSense.

### Personalization

We use your activity, follows, and social graph to personalize your feed, surface relevant content, and prioritize trusted contributions.

### Communications

We may send you:

- Account-related notifications (security alerts, billing confirmations)
- Platform notifications you have opted into (new followers, content replies)
- Service announcements for material changes to the platform

You can manage notification preferences in your account settings.

---

## 3. Cookies and Local Storage

We use cookies and local storage to operate the platform. For a complete list of cookies, their purposes, and durations, see our [Cookie Policy](./cookie-policy.md).

### Session Cookies

We use session cookies to maintain your authenticated state. These are essential for the platform to function and cannot be opted out while using the service.

### Analytics Cookies

When you choose "Accept All" in the cookie consent banner, we load Google Tag Manager (server-side, via `g.voucha.ai`) and Sentry error monitoring in your browser. Neither loads when you choose "Essential Only" or your browser sends a Global Privacy Control signal. Clear the `cookie-consent` local storage preference to show the banner again on your next visit.

### Local Storage

We store user preferences in your browser's local storage, including:

- Theme preference (light/dark)
- Display settings and UI preferences
- Cookie consent choice
- Draft content

These are stored locally on your device and are not transmitted to our servers except as part of normal account sync.

### What We Don't Use

- No third-party advertising cookies
- No Google AdSense or ad network tracking pixels
- No cross-site tracking cookies

---

## 4. Third-Party Services

Vouchington integrates with third-party services that may process your data:

| Service                                                                       | Purpose                                                                                                                                                                                                                                                                                | Data Shared                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Stripe**                                                                    | Billing and subscription management                                                                                                                                                                                                                                                    | Name, email, payment method details; retained for 7 years per financial regulations; email is redacted from the Stripe customer record when you delete your account                                                                                                                                                                                                                                                                                                                                                  |
| **OAuth Providers** (Google, GitHub, Facebook, Apple, X, LinkedIn, Microsoft) | Authentication and friend discovery                                                                                                                                                                                                                                                    | Unique ID, email, name from provider; access tokens where required for friend sync                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **AWS**                                                                       | Infrastructure, file storage (S3 for images, private uploads and data exports), audio and video conversion (MediaConvert), email delivery (SES)                                                                                                                                        | Uploaded images, private audio and video, data export files, email content for delivery                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Google Cloud**                                                              | Transcribing speech and on-screen text from private audio and video uploads                                                                                                                                                                                                            | The uploaded audio or video file. The media type sent is the type recorded for that upload, except audio/mp4 is sent as audio/m4a. A file larger than 20 MiB is stored in Google Cloud Storage for that transcription and then deleted.                                                                                                                                                                                                                                                                              |
| **OpenAI**                                                                    | Content moderation and copyright-intake analysis                                                                                                                                                                                                                                       | Submitted content text for policy review; transcript text from private audio and video uploads; sampled frames from private video uploads; for copyright email submissions: sender name and email address, subject line, full message body, and attachment filenames and metadata                                                                                                                                                                                                                                    |
| **Cloudflare**                                                                | CDN, DDoS protection, edge routing                                                                                                                                                                                                                                                     | IP address, request metadata                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Sentry**                                                                    | Error and performance monitoring. Our servers, API, background workers and edge network report for all visitors under our legitimate interest in keeping the service reliable and secure. Browser monitoring runs only after "Accept All" and without a Global Privacy Control signal. | Error traces; browser click, navigation, console and request breadcrumbs; page URL, referrer and user agent; language and time zone; release-health sessions and performance traces (100% sampled in the browser). Browser events use our `/monitoring` endpoint and the `sentry_previous_trace` session-storage key. URL query strings are scrubbed. We do not attach user IDs, email addresses or usernames; our collection policy excludes cookies, request bodies, AI inputs and outputs, and client-IP headers. |

Each of these providers has their own privacy policy. We select providers who maintain appropriate security and data protection standards.

**Regarding OpenAI:** Content submitted for moderation review, transcript text from private audio and video uploads, sampled frames from private video uploads, and copyright-intake analysis are processed by OpenAI's API under their data processing terms. The audio or video file itself is not sent. For a copyright email submission, this can include the sender's name and email address, subject line, full message body, and attachment filenames and metadata. This data is used only for moderation and to assist copyright moderators, who make every copyright-case decision, and is not used to train OpenAI's models under our API agreement.

**Regarding email delivery:** Outbound emails sent by the platform (notifications, data export links, authentication codes) are delivered via AWS SES. A copy of outbound emails is retained in an internal mailbox for deliverability monitoring.

---

## 5. Data Retention

- **Account data and content** — retained while your account is active
- **Private uploads** — upload links expire after 15 minutes. We treat unfinished requests as abandoned after one hour. Failed and abandoned uploads count toward your limit for 24 hours from the time we issued the permission. We remove the grant record once that window ends and file cleanup succeeds.
- **Deleted account content** — posts are reassigned to a [deleted] tombstone; personal identifying information (email, phone, social logins, passkeys) is removed upon account deletion
- **Recently viewed data** — 30-day rolling retention
- **Notes on things you send followers** — kept for at least 7 days, and after that while a recipient still has the notification. If we hide that notification, for example because the item is no longer visible, we keep the note for up to 90 days so it can come back with the notification. Deleting your account erases your notes.
- **Referral clicks** — landing URLs and campaign tracking fields are removed after 90 days; the remaining attribution record is removed after 24 months
- **Vote and activity data** — older votes are deleted after they have been superseded for 90 days, while your most recent vote is kept; pending federation activity may remain through its supported replay period. Daily anonymous totals of removed post votes remain for engagement metrics.
- **Billing records** — retained as required by financial regulations (typically 7 years); the email address associated with your Stripe customer record is redacted when you delete your account
- **Security logs** — retained for up to 12 months
- **Identity verification** — after verification ends or an account is deleted, we retain only a keyed hash of the identity document and verification lifecycle dates indefinitely to prevent the same document from verifying another account. The retained record has no account, name, image, document details, or provider payload.
- **Copyright case records and evidence** — we keep US copyright notices, appeals, counter-notices,
  correspondence, evidence, and case decisions for three years after the case's last activity. This
  follows the general limit for civil copyright claims (17 U.S.C. §507(b)). The three years do not
  start while any of these is open:
  - the case, a staff review, or a statutory deadline, such as a counter-notice restoration window;
  - a restriction that is still in force;
  - a legal hold, court action, or Copyright Claims Board proceeding that is unresolved; or
  - an incident that still counts under our repeat-infringer policy under 17 U.S.C. §512(i).

  After that, we delete the evidence and the personal data in the case, such as names, contact
  details, signatures, and message text. We keep a minimal record for the repeat-infringer policy:
  that we received the notice, our decisions, the dates, and the repeat-infringer facts. Deleting
  your account does not delete copyright case records. We do not publish private evidence or
  correspondence.

---

## 6. Your Rights

### Access

You may request a copy of your personal data at any time from your account settings. We will prepare a downloadable archive (ZIP file) of CSV files with your account data, described under Data Export below. Exports are typically ready within a few minutes.

### Correction

You may update your account information, username, and profile at any time from your account settings.

### Deletion

You may delete your account at any time from your account settings, except in these cases, where we refuse deletion:

- while your account has a copyright incident that still counts under our repeat-infringer policy;
- while a qualifying court or Copyright Claims Board hold on one of your posts is unresolved; or
- while we must preserve records because of legal process.

Otherwise, account deletion is immediate and irreversible. Upon deletion:

- Your email, phone number, and linked social accounts are permanently removed
- Your posts remain on the platform attributed to [deleted]
- Your votes, bookmarks, and follows are permanently deleted

To delete your account, go to Settings and confirm by typing "delete my account."

### Data Export (Portability)

Your data export is a ZIP file of CSV files, grouped here by category:

- **Profile and sign-in** — `profile.csv` (username, display preferences, bio, settings, created date), `emails.csv`, `phones.csv`, `oauth-accounts.csv` (connected sign-in providers), `passkeys.csv` (passkey details, never private keys), and `consents.csv` (your consent records)
- **Content and activity** — `posts.csv` (all posts created by you), `follower-notes.csv` (notes you added when you shared or sent something to your followers), `votes.csv` (your current votes and superseded votes still retained during the 90-day window or federation replay period), `bookmarks.csv` (saves, follows, hides, mutes, blocks, subscriptions, and other bookmarks), `entity-relations.csv` (topics you tagged yourself with and posts that mention you), `followed-rss-feeds.csv`, `followed-topics.csv`, and `referral-attributions.csv`
- **Private audio and video** — `media-uploads.csv` lists each remaining upload request, including pending and failed requests. It gives the upload ID, declared file type, size in bytes, status, creation time and any stored transcript. Deleted uploads and the media files themselves are excluded.
- **Copyright records** — `copyright-notices-filed.csv`, `copyright-appeals.csv`, and `copyright-counter-notices.csv` (what you submitted yourself), `copyright-cases.csv` (accepted cases you are part of, as members see them), and `copyright-repeat-infringer-incidents.csv` and `copyright-repeat-infringer-reviews.csv` (repeat-infringer records about your account). Text that the retention period has erased appears blank or marked as erased.

Download links expire after 7 days. You can request a new export at any time.

### Opt-Out

You can opt out of analytics and non-essential cookie processing using the cookie consent banner when it is presented. If you have already made a cookie choice and want to change it, clear the `cookie-consent` entry from your browser's local storage and reload the page to see the banner again. You may also opt out of additional non-essential data processing by contacting us at team@voucha.ai. Note that essential processing required to operate the service (authentication, trust scoring) cannot be opted out while using the platform.

### GDPR and CCPA

If you are in the European Economic Area, you have rights under GDPR including the right to access, rectification, erasure, restriction of processing, data portability, and the right to object. You also have the right to lodge a complaint with a supervisory authority, such as the data protection authority where you live or work, or where you believe a violation occurred. If you are in California, you have rights under CCPA including the right to know, delete, and opt-out of sale of personal information. **Vouchington does not sell personal information.**

To exercise any of these rights, contact us at team@voucha.ai or use the self-service tools in your account settings.

---

## 7. Children's Privacy

Vouchington is not directed at children under 13. We do not knowingly collect personal information from children under 13. If we become aware that we have collected information from a child under 13, we will delete that account and associated data promptly.

If you believe a child under 13 has created an account, please contact us at team@voucha.ai.

---

## 8. Security

We take security seriously and implement appropriate technical and organizational measures, including:

- **Encryption in transit** — all data transmitted between your browser and our servers uses TLS encryption
- **Secure credential storage** — one-time authentication codes are stored as SHA-256 hashes; API keys are stored as SHA-256 hashes and cannot be recovered after creation
- **Rate limiting** — API endpoints and authentication flows are rate-limited to prevent abuse
- **Access controls** — internal access to user data is restricted to authorized personnel

No system is completely secure. If you suspect a security issue, please report it to team@voucha.ai.

---

## 9. International Data Transfers

Vouchington is operated from the United States. If you are located outside the United States, your information may be transferred to and processed in the United States and other countries where our service providers operate. We take steps to ensure that such transfers comply with applicable data protection laws.

---

## 10. Changes to This Policy

We may update this Privacy Policy from time to time. We will notify you of material changes via the platform. For changes that materially affect how we process your personal data, we will seek your affirmative re-consent before the changes take effect. The "Effective Date" at the top of this page indicates when the policy was last revised.

---

## 11. Contact

If you have questions about this Privacy Policy or how we handle your data, contact us at:

**Voucha, Inc.**
team@voucha.ai
