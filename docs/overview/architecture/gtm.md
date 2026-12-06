# Server-Side Google Tag Manager (sGTM)

Browser tracking requests go directly to the dedicated GTM host `https://g.voucha.ai`. GTM cannot be proxied through the Cloudflare Worker, so the web app loads the script from that host explicitly after the user grants analytics consent.

When `NEXT_PUBLIC_GTM_ID` is unset, GTM is fully disabled and the browser never makes requests to `g.voucha.ai`. The ID is public browser config and must stay runtime-configured, not baked into Docker images.

GTM is loaded client-side only after `cookie-consent` is set to `all` in local storage and the browser is not sending Global Privacy Control. GPC suppresses both GTM and browser Sentry even when stale local consent says `all`. Removing the GTM React tracker does not unload an already executing third-party container. The app does not render a `<noscript>` iframe fallback because the fallback would either bypass consent or never run under the current client-side consent model.
