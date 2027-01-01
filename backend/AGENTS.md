# Backend

- Load skills: `typescript-authoring`, `typescript-rules`, `http-api-design`, `integrations-rules`, `structured-logging`.
- Log deployed code through `@ts-shared/utils/logger`: a fixed message, fields, and an `event` on lines an alarm or query counts.
- Architecture: [overview index](../docs/overview/architecture/README.md).
- Anonymous list endpoints clamp their limit with `clampAnonLimit`.
- Store bearer, OAuth/social, TOTP, and OTP secrets through `@modules/token-secrets`, never raw.
- Read the replica by default. Payments, sign-in, moderation, and checks that can refuse a write read
  the primary (`vouchington-postgres` skill, "Read routing"); other queue jobs, above all frequent
  ones such as entity listeners, wait out replica lag with `replicaReadJobOptions()`
  (`voucha-queue-authoring` skill).
- Report errors through `@modules/on-error`, including a route that catches to change the response
  shape (it ignores 4xx).
- Use `index.mts` barrels. Development and tests run sources directly; only the image build compiles
  them (`scripts/bun-compiler/compile-backend-binaries.mts`), so a new run-time file read relative to a
  module must be staged there. Generic utilities belong in `backend/modules/` (`@modules/foo`),
  never `backend/lib/`. Functions receiving a user take `currentUser`/`currentUserId` first.
- Tag each direct external API call function `/* no-mistakes: integration=<provider> */`.
- Decode HTML bytes with `@jongleberry/vurst-html` `decodeHtml` and extract inbound MIME bodies with
  `postal-mime`; no local charset sniffing.
