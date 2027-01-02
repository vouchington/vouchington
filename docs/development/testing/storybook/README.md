# Storybook

Source entrypoint: [web/storybook/README.md](../../../../web/storybook/README.md).

## Run one story file

CI tests every story in Chromium, including accessibility. To run one file before pushing:

```bash
VITEST_STORYBOOK_BROWSER=1 pnpm exec vitest run --project web-storybook-browser web/storybook/entities/news.stories.tsx
```

Without the variable Vitest leaves the project out and reports `No test files found`. If Chromium is
missing, run `pnpm exec playwright install chromium`. Chromium does not start inside an agent's command
sandbox, so run this outside it.

## Troubleshooting

- **Browser startup failures** (`Vitest failed to find the runner`, `Failed to connect to the browser session`) are pre-test Vitest/Chromium handshake races, not story failures. The tooling Storybook browser runner owns one session budget across bounded whole-process retries, and its diagnostics artifact records the furthest proven bootstrap stage. Describe the repository fix as bounded recycling around an opaque dependency bootstrap failure, not as a fix for the dependency defect.
- **`optimized dependencies changed. reloading`** means Vite discovered a package after the first optimize pass and aborted in-flight fetches; add it to `storybookBrowserOptimizeDeps`.
- **`next/image` namespace errors** mean the browser-mode alias is not scoped to the `web-storybook-browser` project, so it would leak into the published Storybook build.
- **`React.use is not a function`** means a server component leaked into a story; alias it to a stub under `web/storybook/mocks/`.
- **`userEvent.tab()` leaves focus before an `inert` subtree.** `storybook/test` bundles Testing Library's synthetic tab-order calculation, which can pick a focusable descendant of an inert ancestor that Chromium refuses to focus. When a story must verify real sequential keyboard navigation, use `vitest/browser` `userEvent.tab()` while `globalThis.__vitest_browser__` is present (the Playwright provider sends a native Tab). Keep an explicit-focus fallback so the story still runs in published Storybook, do not count the fallback as Tab-order coverage, and remove the workaround when testing-library/user-event#1215 or storybookjs/storybook#27138 land.
