# Client freshness

In December 2026, one news tab made 266 requests for Hacker News settings in about
55 minutes ([#8728](https://github.com/vouchington/vouchington/issues/8728)).
Every open tab multiplies the cost of a timer, even when nothing changes.

[The web rule](../../../web/AGENTS.md#rendering-and-routing) follows
[ratchet-code’s React freshness guidance](https://github.com/jongleberry/ratchet-stack/blob/main/plugins/ratchet-code/skills/react-app-structure/references/freshness.md).

- [#8799](https://github.com/vouchington/vouchington/issues/8799) lets server configuration wait
  for the next load or navigation. A user expects their own changes immediately, so tabs share
  settings locally. Another device picks them up on its next load. Global feature flags, CAPTCHA settings and
  content limits can lag that load by about 10 seconds on a fresh server render. Each web process
  [shares the read](../../../web/lib/shared-read.ts)
  ([#8835](https://github.com/vouchington/vouchington/issues/8835)).
  A form may still show the previous limit after an operator changes it. The backend applies
  current limits on writes. The Worker controls the separate lifetime of cached public responses.
- [#8805](https://github.com/vouchington/vouchington/issues/8805) lets signed-in users see new
  notifications without reopening the inbox. The standing poll pauses in hidden tabs.
- [#8802](https://github.com/vouchington/vouchington/issues/8802) identified progress polls.
  The final decision in [#8799](https://github.com/vouchington/vouchington/issues/8799) allows a bounded wait for a specific result, such as an export,
  when adding a stream solely for that wait would add needless complexity.
- [#9127](https://github.com/vouchington/vouchington/issues/9127) uses the Stripe redirect to
  confirm checkout immediately. The webhook still covers users who never return.
  See [ratchet-backend’s webhook receiving guidance](https://github.com/jongleberry/ratchet-stack/blob/main/plugins/ratchet-backend/skills/webhooks/references/receiving.md).

The [timer rule](../../../ast-grep-rules/web-no-client-polling.yml) lists allowed timers and
their bounds. The [Playwright idle request budget](../../../playwright/tests/routes/idle-api-budget.spec.mts)
checks actual browser traffic.
