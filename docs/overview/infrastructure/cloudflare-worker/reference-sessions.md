# Sessions

[Back to Cloudflare Worker](README.md#sessions)

- The shared JWT verifier accepts only UUIDv7 device/session IDs. Edge verification decides cache
  bypass only; backend pairing and revocation remain authoritative for authentication.
