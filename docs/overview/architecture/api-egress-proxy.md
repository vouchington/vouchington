# API egress proxy

The API tasks run without public IPv4. Provider calls that still require IPv4 can use a Squid HTTP
CONNECT sidecar hosted by the `worker-cpu` ECS service and reached through ECS Service Connect at
`http://api-egress-proxy:3128`.

This is an explicit transport, not an ambient process proxy. The API does not set `HTTP_PROXY` or
`HTTPS_PROXY`. Each supported provider owns a boolean in the `api-egress-proxy` DynamicConfig
namespace, read at request time. Worker entrypoints do not install a resolver, so shared clients
remain direct there. An enabled route with a missing or invalid `API_EGRESS_PROXY_URL` fails
closed, and a failed proxied request never retries through the direct path.

The proxy accepts CONNECT to port 443 only, blocks private, link-local, metadata, documentation, and
reserved destinations after DNS resolution, performs no TLS interception, and does not cache.
Application clients retain provider TLS verification and authentication end to end.
