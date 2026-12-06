# Caching Strategy reference

[Back to Caching Strategy](caching-strategy.md)

## Cache Tiers

The read path below traces a request across all three tiers, plus where the invalidation/purge
path re-enters at Tier 1 for legal removal. The Worker alone chooses HTTP cache lifetimes;
Valkey cache lifetimes are independent.

```mermaid
flowchart TD
    Req[Client request] --> Aud
    subgraph Tier1["Tier 1: CF Worker edge (Workers Cache)"]
        Aud{"Cacheable audience? (bot/anon/static)"} -- "no: authenticated/bypass" --> Bypass["Proxy directly to origin"]
        Aud -- yes --> Hit{"Workers Cache HIT?"}
        Hit -- HIT --> Rewrite["Rewrite placeholder nonce, return"]
        Hit -- MISS --> Origin["CachedOrigin fetches backend/web origin"]
    end
    Bypass --> Backend["Backend handles request"]
    Origin --> Backend
    subgraph Tier3["Tier 3: Backend Valkey cache"]
        Backend --> VCheck{"Valkey entity/search hit?"}
        VCheck -- yes --> VHit["Return cached value"]
        VCheck -- no --> PG["Query PostgreSQL, populate Valkey"]
    end
    VHit --> Headers["Tier 2: origin signals public or private, no-store"]
    PG --> Headers
    Headers --> EdgeWrite["CF Worker applies its TTL policy, writes Workers Cache"]
    Mutation["Routine mutation"] --> Invalidate["Evict affected origin entity caches"]
    Legal["Copyright or account deletion"] --> Fence["Advance anonymous origin namespace"]
    Fence --> Purge["Legal Cache-Tag purge at CachedOrigin"]
```

<a id="tier-1-cf-worker-edge-cache-workers-cache"></a>The Tier 1 key holds no cookies; the anonymous audience also partitions by UI locale, omitted at the default locale. See [cache key separation](../infrastructure/cloudflare-worker/reference-caching-architecture.md).

### Contents

- <a id="origin-and-browser-vary-boundaries"></a>[Origin and Browser `Vary` Boundaries](reference-origin-and-browser-vary-boundaries.md)
- <a id="tier-3-backend-valkey-cache"></a>[Tier 3: Backend Valkey Cache](reference-tier-3-backend-valkey-cache.md)
