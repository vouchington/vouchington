# Playwright

- Load skills: `playwright-authoring`, `playwright-rules`, `test-authoring`.
- Suite docs: [Playwright index](../docs/development/testing/playwright/README.md).
- Run against Next standalone `node server.js` and `wrangler dev dist/index.js --no-bundle`.
- Global setup calls `pinPlaywrightSeedCrawlAnchor()` before seeding so all workers share crawl IDs.
- Own rendered UI/layout/responsive overflow, storage/cookies, focus/input, navigation, hydration,
  console/page errors, and browser network observations.
- A test opens its starting page by URL once, then reaches every other page through the UI, by clicking links, buttons and controls. A typed URL or a hand-built query string passes even when nothing in the UI leads there. `playwright-no-mid-test-navigation` and `playwright-no-query-string-navigation` enforce this; their `ignores:` lists only shrink.
