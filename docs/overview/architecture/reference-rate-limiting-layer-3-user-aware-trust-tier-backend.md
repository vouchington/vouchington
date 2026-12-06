# Rate Limiting reference

[Back to Rate Limiting](rate-limiting.md)

## Layer 3: User-Aware Trust Tier (Backend)

General-purpose, user-aware rate limiting with thresholds that adjust based on user trust signals.

### Trust Tier

Computed by `computeTrustTier`; see the canonical trust-tier definition for scoring signals and penalties. Higher trust = higher rate limits.

The special cases define the new-account cooling period and administrator override.
Session trust tiers use the session's MFA-filtered roles, so the administrator override requires
the same completed MFA assurance as administrator authority.
