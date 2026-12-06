# Sitemaps

[Back to Cloudflare Worker](README.md#sitemaps)

Caches sitemap responses from the sitemap CloudFront origin for `/sitemap.xml` and supported `/sitemaps/*` XML paths for a configurable time (1 day). Unsupported sitemap paths, including paths that contain URL-encoded dot, slash, or backslash octets, are rejected at the edge and are not fetched from the origin.
