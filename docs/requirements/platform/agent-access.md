# Agent Access

How Vouchington steers AI agents to its API and MCP server instead of the website.

## Principle

- **Agents can't be blocked.** An agent that can't find an API automates the website in a browser
  instead.
- **Browser automation is the worst path.** It costs more for everyone, because it renders full
  pages, runs scripts and loads bot mitigation. It also hides the fact that an agent acted, so
  neither Vouchington nor other users can tell.
- **So make the API and MCP the easiest path, and show users when it was used.**
  - Discovery documents name the MCP server and how to authenticate to it.
  - Content created through the API or MCP carries
    [provenance](../content/content-provenance.md) that other users can see.

## Discovery

- Public discovery documents advertise the user MCP server and the API-key settings page.
- An advertised path stays a private route:
  - Pages at that path never carry discovery `Link` headers.
  - `robots.txt` and traffic advice keep disallowing it. Crawl rules apply to indexing crawlers,
    not to authenticated requests.
- Agents authenticate with OAuth, discovered from the MCP server's `401` `WWW-Authenticate`
  challenge (RFC 9728), or with a user MCP API key. The protected-resource metadata is linked only
  from that challenge, so discovery documents name no further path; see
  [OAuth authorization server](../security/OAUTH-AUTHORIZATION-SERVER.md#protected-resources-and-discovery).
- Tools are discovered by calling `tools/list` with that credential. Public discovery does not link
  the MCP catalog page on the docs site, because that page requires Basic Auth.
- Every call to the user MCP server, with either credential, is recorded in the durable per-call
  audit log before it runs; see the
  [MCP tools architecture](../../overview/architecture/services/README.md).
- The admin MCP server never appears in public discovery. Staff docs own it, in the
  admin API README. It accepts OAuth access tokens only, never
  API keys, and audits every call.
- Discovery documents never contain credentials or URLs that carry credentials.

## Adding an Advertised Interface

- Only an interface that is built for agents and authenticated by the user's own credential
  qualifies.

## Delegated Contribution Admission

For MCP create tools, an API key or OAuth token with the write scope replaces CAPTCHA,
App Attest and the reCAPTCHA assessment. The credential owner's quotas and suspensions
still apply, including the REST administrator capacity exemption. Each tool requires a UUID
`idempotency_key`, fed into the same durable admission identity as its REST route. Equal
keys and bodies replay the original result; changed bodies are refused.

Creates with no post to bind admission to (community, content report, review dispute, moderation
appeal and community application) keep the same required key, replay and conflict codes; see the
[MCP architecture](../../overview/architecture/mcp/README.md).

## Related

- [SEO machine-readable discovery](../seo/SEO.md#machine-readable-discovery)
- [API keys](../users/api-keys.md)
