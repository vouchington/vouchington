# Sitemaps

Vouchington generates XML sitemaps for public content and uploads them to private S3. The Cloudflare Worker fetches them through a CloudFront distribution that uses Origin Access Control.

## Architecture

Generation and upload flow from the scheduled job through to edge delivery:

```mermaid
flowchart TD
  J[Scheduled job: daily-queries] --> SVC["@services/sitemaps"]
  SVC -->|generates XML, gzipped| GEN[Sitemap index and child sitemap files]
  GEN --> S3["Private S3"]
  S3 -->|CloudFront OAC| CF[CloudFront sitemap distribution]
  CF --> W["Cloudflare Worker (/sitemap.xml and /sitemaps/*)"]
  W --> R{Supported sitemap path?}
  R -- yes --> FETCH[Fetch object from S3 via CloudFront]
  R -- no --> NF[404 at the edge]
```

Day and family rebuilds stage child files under an opaque generation ID. Each job reads one bounded
keyset page and persists its position and fixed source ID ceiling before the next job runs. The
ceiling excludes newly created identities from an in-progress generation; visibility and content
updates are observed when each page is read. Progress has a runtime-configured maximum age; an expired candidate restarts from current sources
and retires abandoned children without replacing the published generation. The stable index and its
compact generation manifest commit atomically in one S3 object only after every staged
child exists, so failed or unfinished rebuilds leave the prior public index intact. Child URLs
include the generation ID so cached old indexes continue to resolve to their original files.

A rolling hash of the ordered URLs and modification times reuses the current complete generation
when all day or family contents match, even when the source page limit changes. All child URLs remain stable for that unchanged logical sitemap;
changed content rotates the complete generation. Comparison still stages candidate children, which
become bounded retirement work when the published generation is reused. No children are shared
across generation prefixes.

The Worker only maps supported sitemap XML paths to S3 object keys. Unsupported paths, including
paths with impossible `YYYY-MM-DD` dates or URL-encoded dot, slash, or backslash octets, return 404
at the edge and are not fetched from S3.

## Generation cleanup

Generation cleanup delays removal of replaced child objects until the Worker cache lifetime,
stale revalidation window, and stale error allowance have elapsed. The Worker caps the sitemap
cache TTL; the cleanup grace has a matching minimum in DynamicConfig. Nightly work starts a
bounded cleanup pass, and separate continuation jobs resume its durable record and page cursor
until drained. The nightly overlap window is runtime-configured independently of the weekly window.

Eligibility follows the [SEO requirements](../../requirements/seo/SEO.md).

## Google News Sitemaps

Vouchington's `/news` section is a curated feed of **external** articles; the canonical URL of each item lives on a third-party domain. Google News sitemaps require that articles be hosted on the submitting site, so a News sitemap with `<news:news>` namespace is **not applicable** here. If Vouchington ever hosts original news content at `/news/[slug]`, revisit this decision.
