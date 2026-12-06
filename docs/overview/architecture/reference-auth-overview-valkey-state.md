# Authentication Overview reference

[Back to Authentication Overview](auth-overview.md)

## JWT key rotation

Session JWT keys are ordered arrays, newest first, on both backend and Worker:

1. Prepend the new key pair to both arrays
2. Deploy backend and Cloudflare Worker with both keys present
3. Wait for old JWTs to expire
4. Drop the trailing old key

## Request Flow

The Cloudflare Worker is the public entry point. It routes API and sitemap traffic directly, and only requests sent to the web origin then run the Next.js proxy (`web/proxy.ts`):

```mermaid
flowchart TD
  B[Browser request] --> CF[Cloudflare Worker]
  CF --> API{Path}
  API -- "/api/* or /infra/*" --> BE[Backend :2900]
  API -- "/sitemap.xml or /sitemaps/*" --> SM[Sitemap CloudFront origin]
  API -- "everything else" --> WEB[Web origin]
  WEB --> P[web/proxy.ts]
  P --> D{st decodes as valid session payload?}
  D -- no --> DROP[Drop dt/st before forwarding]
  D -- yes --> F{sca expired?}
  F -- no --> APP[Forward sanitized dt/st to app request]
  F -- yes --> PATCH[PATCH /api/v1/session with dt/st]
  PATCH --> REFRESH[Validate dt/st pair and run hot/warm/cold path]
  REFRESH --> TOKENS[Return dt/st plus dte/ste]
  TOKENS --> APP
  APP --> SET[Set dt/st cookies using backend-controlled maxAge]
```
