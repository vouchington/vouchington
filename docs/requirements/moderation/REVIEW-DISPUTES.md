# Review Disputes

Review disputes let a verified topic claimant formally contest a review of their topic on legal
grounds. This is deliberately narrower than a [moderation appeal](./MODERATION-APPEALS.md): only a
user with a verified `topic_claim` for the reviewed topic can dispute.

- Resolution is `remove` (the reviewed post is removed), `annotate` (the delivered response is published
  verbatim as a public rebuttal and the review stays up), or `dismiss`.
- Staff can save up to 2,000 characters. Approval requires a nonblank response within that limit
  and locks it for delivery. Staff can still edit private notes before delivery.
- As with appeals, a `dispute-resolution` AI agent only drafts. No text reaches the disputant
  without a moderator approving and delivering it, and the post author is notified when removal or
  annotation applies.
- A claim is verified by domain ownership or by an administrator, and can later be revoked.
