# Scheduled Prompts

Rotating maintenance prompts in [scheduled/](scheduled/). Each prompt runs locally from a session an operator
schedules; there is no GitHub Actions scheduler. The scheduler supplies the wrapper that renders
the selected prompt. Prompts marked `harness-scheduled-completion: issue` complete through an
issue instead of a pull request. Prompts additionally marked
`harness-scheduled-scope: existing-issues` inspect one stable ascending page of at most 50 open
issues per run; the caller supplies scope metadata, not an issue snapshot or cursor. Scheduling
tooling consumes these markers; keep their exact text stable.

## Prompt Index

- [accessibility.md](scheduled/accessibility.md)
- [agent-sandbox-policy.md](scheduled/agent-sandbox-policy.md)
- [agent-skill-docs.md](scheduled/agent-skill-docs.md)
- [api-performance.md](scheduled/api-performance.md)
- [auth.md](scheduled/auth.md)
- [backend-real-tests.md](scheduled/backend-real-tests.md)
- [caching.md](scheduled/caching.md)
- [ci.md](scheduled/ci.md)
- [ci-job-runtime.md](scheduled/ci-job-runtime.md)
- [ci-log-quality.md](scheduled/ci-log-quality.md)
- [cloudflare-worker.md](scheduled/cloudflare-worker.md)
- [automation-fix-prevention.md](scheduled/automation-fix-prevention.md)
- [crawler-rss.md](scheduled/crawler-rss.md)
- [dependencies.md](scheduled/dependencies.md)
- [docker.md](scheduled/docker.md)
- [docs.md](scheduled/docs.md)
- [feature-flags.md](scheduled/feature-flags.md)
- [first-party-dependencies.md](scheduled/first-party-dependencies.md)
- [github-issue-hygiene.md](scheduled/github-issue-hygiene.md)
- [loading-states.md](scheduled/loading-states.md)
- [localization.md](scheduled/localization.md)
- [moderation.md](scheduled/moderation.md)
- [native-pending-adoption.md](scheduled/native-pending-adoption.md)
- [notifications.md](scheduled/notifications.md)
- [observability.md](scheduled/observability.md)
- [playwright.md](scheduled/playwright.md)
- [post-merge-review.md](scheduled/post-merge-review.md)
- [postgresql-explain-analyze.md](scheduled/postgresql-explain-analyze.md)
- [postgresql-explain-coverage.md](scheduled/postgresql-explain-coverage.md)
- [postgresql-schema-growth.md](scheduled/postgresql-schema-growth.md)
- [privacy-data-retention.md](scheduled/privacy-data-retention.md)
- [queues-workers.md](scheduled/queues-workers.md)
- [rate-limiting.md](scheduled/rate-limiting.md)
- [react.md](scheduled/react.md)
- [runtime-spot-resilience.md](scheduled/runtime-spot-resilience.md)
- [search.md](scheduled/search.md)
- [security.md](scheduled/security.md)
- [seo-indexing.md](scheduled/seo-indexing.md)
- [simplify.md](scheduled/simplify.md)
- [static-code-analysis.md](scheduled/static-code-analysis.md)
- [storybook.md](scheduled/storybook.md)
- [supply-chain-security.md](scheduled/supply-chain-security.md)
- [test-pruning.md](scheduled/test-pruning.md)
- [translation-safety.md](scheduled/translation-safety.md)
- [ui-internationalization.md](scheduled/ui-internationalization.md)
- [upstream-adoption.md](scheduled/upstream-adoption.md)
- [valkey.md](scheduled/valkey.md)
- [vitest.md](scheduled/vitest.md)
- [web-design.md](scheduled/web-design.md)

## Update Checklist

- Add new prompts as standalone Markdown files in [scheduled/](scheduled/) and link each from the
  list above; `ci/check-scheduled-prompt-index-policy.mts` checks that every prompt appears
  exactly once and every link resolves.
- Point at upstream skills by name instead of restating their rules; keep a prompt's scope,
  repo-specific targets, and boundaries with sibling prompts. Process the wrapper already injects
  stays out.
- Fix a stale linked source-of-truth doc before anchoring a prompt to it.
