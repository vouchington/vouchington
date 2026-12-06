# Playwright

Source entrypoint: [playwright/README.md](../../../../playwright/README.md). Run `pnpm run test:playwright`. Agent rules: [playwright/AGENTS.md](../../../../playwright/AGENTS.md). Suite-level constraints (timeouts, production builds, credentialed suite) are in [E2E and Visual](../../reference-tests-e2e-and-visual.md).

## Hooks and seeding

A `beforeAll` can re-enter in the same worker under `fullyParallel`, so call `randomSuffix()` inside the hook, not at module scope, or a hoisted suffix seeds the same unique slug twice.

## Authentication

- **`AUTH_STATE`** (shared seeded admin-capable user, session captured once through the real `/login` UI) is the default for specs that only need a signed-in user.
- **`loginAsUser`** after `createTestUser()` is for specs that must create users at runtime. It does not navigate; call `navigateTo` afterward.
- **`withCleanUser`** is for specs that assert activity-derived state. The seeded user's follows, votes, saves, and notifications accumulate across runs, so with `AUTH_STATE` do not assert `toHaveCount(0)` on follows, saves, mutes, or blocks, an empty notifications inbox, exact feed ordering that depends on follows, or "no activity yet" copy.
- Do not use `loginAsTestUser` or `loginAsAdmin` in new tests.

## Locators and hydration

Page load and network-idle do not prove client handlers are attached. Use `navigateTo()`, never `page.goto()`, and assert a control is enabled before the first interaction; a control that must not receive an early click renders disabled until hydration. For below-fold components scroll into view and call `waitForBelowFoldHydration`. Use `pressSequentially()` for inputs with React handlers. The sidebar starts open without a cookie, so layout-sensitive tests call `ensureSidebarOpen` or close it first.

Signed-out tests inherit storage with cookie-consent state: clear cookies for anonymous behavior but do not call `localStorage.clear()` unless the test is about cookie consent.

## Async work, Turnstile, and passkeys

Background jobs can take up to a minute. Do not trigger a UI action and wait for the queued job; seed the end state directly with the backend test-helper factories, mock upload endpoints with `page.route()`, and use the RSS import route-mock helper. Turnstile is stubbed by `navigateTo()`, so login specs mock the token endpoint and still assert the submit button is enabled before clicking. Discoverable passkey sign-in cannot be automated reliably with Chrome's headless CDP virtual authenticator; route-mock the options and verify endpoints and stub `navigator.credentials.get`, and keep real WebAuthn verification in backend tests.

## AWS and Google Cloud in the browser stack

The browser stack has no AWS account and no AWS Emulator (that serves the Vitest projects), so a request that reaches AWS fails with `Could not load credentials from any providers`, and the UI error monitor fails the test on the resulting 5xx and error toast. Neither Playwright project has a Google Cloud project, so when `VERTEX_*` is unset `playwright/test-helpers/launch-api.mts` installs the shared in-process fake Vertex (`dev/fake-vertex.mts`) for Google STS, IAM, `embedContent`, and batch/GCS routes with deterministic embeddings, so semantic search and the topic similarity panels work. Stub any other AWS- or Google-backed call with `page.route()` or seed its end state.
