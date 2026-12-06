# Crawling Architecture reference

[Back to Crawling Architecture](crawling.md)

## Referral Link Crawling

```mermaid
flowchart TD
  D[Scheduled dispatcher] --> Q[Shared background-cpu worker]
  Q --> C{Hostname crawler type}
  C -- fetch --> F[Standard crawler handler]
  C -- automation --> A[Browser crawler handler]
```

Referral links use a full HTML crawl with markdown and no embeddings. The `automation` path is for client-side rendered pages; the `fetch` path uses the standard crawler.
