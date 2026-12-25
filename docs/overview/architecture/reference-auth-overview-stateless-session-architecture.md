# Authentication Overview reference

[Back to Authentication Overview](auth-overview.md)

## Signed credentials and durable authority

Signed access credentials carry request claims, while PostgreSQL determines whether the owning
user and session remain live. Device credentials authorize renewal of that session; they do not
authorize an ordinary mutation without a paired access credential. This separation lets access
credentials expire frequently without turning a copied device cookie into a general API credential.

The primary session row retains current device authority, its original lifetime and revocation.
Valkey revocation markers provide early rejection; a cache miss cannot establish that a session
is active. Missing or revoked primary authority cannot be recovered by presenting a device cookie.
Session rows also retain the mint receipt needed by exact OAuth completion replay, so pruning them
independently of their owner would weaken that protocol.

### Request claim freshness

Hot, warm and cold claim paths control when current user claims need reloading, independently of
credential rotation. Request-local enrichment can reflect changed membership or roles without
changing the signed principal, device epoch, expiry or original authentication assurance.

Server rendering never renews authenticated credentials. Browser renewal coordinates across tabs
to avoid racing a rotating device credential against its own reuse detection. Failed coordination
or failed renewal reaches sign-in. Binding mismatches become anonymous requests rather than
preventing logout or recovery.

### Browser key possession

Chrome device-bound sessions add a browser-held public-key proof to renewal. The key binding lives
on the same PostgreSQL session row as device authority. The protocol's single-use challenges are
rows in `authentication_challenges`, shared with the other sign-in challenges and cleaned up with
them, so losing Valkey data cannot leave a new session without the binding it was offered. A used or
expired challenge asks a bound session for a new proof without losing the binding.

Registration and renewal are browser-owned background protocols. Their narrow ingress exception
permits missing browser-origin and application-metadata headers; it does not bypass authenticated
Worker ingress or the device credential, nonce and key checks. Key possession is checked inside
the authority lock used for credential rotation, preventing an ordinary renewal from racing a
registration into an unbound session.

The implementation follows the current Chromium producer rather than assuming every field in an
earlier specification draft is emitted. Its proofs use raw compact JWT values, a registration key
in the protected header, and optional audience binding. See the
[Chromium implementation](https://chromium.googlesource.com/chromium/src/+/main/net/device_bound_sessions/)
and [Chrome protocol documentation](https://developer.chrome.com/docs/web-platform/device-bound-session-credentials).

Recovery and credential bootstrap remain available when a browser loses its key. A failed bound
renewal reaches sign-in instead of removing the durable binding and silently continuing unbound.
Logout tells Chrome to discard its cookie-bound session. Bound and unbound renewal preserve the
same suspended-account access needed for appeals; mutation restrictions remain separate.

An active-session cap bounds each user's unrevoked, unexpired sessions independently of credential
lifetime. Creating a new session revokes the oldest excess sessions in the same database transaction,
while preserving the new session. Renewing or replaying an existing session does not consume another
slot. Lowering the configured cap leaves current sessions valid until the next new session is created;
revocation work remains bounded by the hard maximum during that interval. The cap is best effort:
concurrent admissions may briefly exceed it, and the next admission evicts the excess. The
[session limits configuration](../../../backend/services/jwt-session/session-limits-config.mts)
owns the default and hard maximum. Eviction retains session rows and their replay receipts, and
publishes the existing Valkey revocation markers after commit.
Expiry-ordered candidate reads keep retained expired rows out of the work set; creation-order
eviction and last-seen listing sort only the bounded active set.

Browser refresh authority also has a session record, independent of the signed access claims.
That record preserves browser-key binding across every renewal path, including access-cookie
rotation and credential-completion replay. Losing the record requires sign-in instead of restoring
an unbound session from a device cookie. Access verification remains separate from key-possession
proof: DBSC controls renewal, not each ordinary request.
