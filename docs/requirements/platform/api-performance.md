# API Performance Requirements

Performance conventions for backend API routes. Cache lifetimes, round-trip counts and limits are
read from code and configuration.

## Principles

- **Count sequential round trips, not calls.** Parallel calls inside `streamJsonObject` or
  `Promise.all` count as one. Keep the serial depth of an endpoint small, and let test diagnostics
  show repeats and depth.
- **Cache by audience.** Logged-out, non-personalized GETs set `Cache-Control` for the CDN. Entity
  reads go through the Valkey entity-cache getters, and logged-out list or search uses the cached
  search wrappers. Authenticated users get fresh personalized results.
- **Get-or-create on identity-backed lookup tables reads first.** Read existing rows (replica lag
  permitting) and write only what is missing. When the primary must reconcile, use `MERGE` or an
  advisory-locked re-check rather than conflict-heavy `INSERT ... ON CONFLICT`, because
  existing-row conflicts still advance identity sequences.

## Personal follows and subscriptions

Personalized reads depend on the viewer's follows and subscriptions. Admission limits keep those
sets manageable before they amplify the cost of feed and recommendation reads. Each relation type
has its own allowance, so following sources does not consume the allowance for following people.

A refusal leaves existing follows and subscriptions intact. Removing an existing relation frees
room for another of the same type, while lowering an allowance never deletes a user's choices.
Imports report skipped additions, and incidental auto-follows do not prevent the user's primary
action from succeeding. System moves preserve existing relationships even above an allowance.
Safety actions, including blocks and mutes, remain available independently of these limits.

## Related

- [API design decisions](../api/README.md)
- [backend/api/AGENTS.md](../../../backend/api/AGENTS.md)
- [Valkey caching](../../development/valkey/README.md)
- [Rate limiting](../../overview/architecture/rate-limiting.md)
