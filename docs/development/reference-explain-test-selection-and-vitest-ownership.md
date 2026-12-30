# Explain Test Selection and Vitest Ownership

[Back to Vitest Projects](reference-tests-vitest-projects.md#explain-test-selection-and-vitest-ownership)

Use the `no-mistakes tests` planner (`plan vitest`, `why`, `targets`) before choosing tests by filename or directory. Batch all changed sources for the same framework across the whole repository in one `plan` call, save the JSON, and use `why` and `targets` for single-file diagnostics.

## Which tests run under Bun?

[Pull requests and merge queues](ci.md#pull-request-and-merge-queue-test-selection) use the planner to select files within eligible suites. A `vitest` target identifies the project that owns a test. The workflow chooses the runner. For example, the web project runs with `bun test`, while the Storybook browser project uses Vitest.

To check one source change from the repository root, inspect the plan and then run its paired test through the web project's launcher.

```sh
pnpm exec no-mistakes --timeout 300 tests plan vitest --environment pullRequest \
  --changed-file web/.storybook/post-detail-aside-aliases.ts --format json |
  jq '.selected_tests[] | select(.test_file == "web/.storybook/post-detail-aside-aliases.test.ts")'

bun --no-env-file test-helpers/bun-test/run.mts web web/.storybook/post-detail-aside-aliases.test.ts
```

The paired file should have a `web` target and a `test` reason. The second command runs only that file. The plan can also select other dependents and a sample. The [launcher](../../test-helpers/bun-test/run.mts) reads the project's globs, aliases and setup files before invoking Bun. Calling `bun test` directly skips that setup.

If a file appears in the plan but did not run, compare the `test-plan-report` artifact with the job's JUnit paths. The [selector](../../ci/test-plan/selection.mts) groups files by job, so the same list can reach several projects. Each launcher keeps only paths its project owns. For a sharded job, check the assigned file list or shard number. On a full [web run](../../.github/workflows/tests-web.yml), Node sizes the matrix and Bun uses `--shard` to divide the project files.

## Reading a plan

<a id="traceable-vitest-setup-files"></a>The planner traces Vitest `setupFiles` and `globalSetup` entries only when each entry is a plain literal relative path, or an identifier bound to one. A call expression such as `resolve(process.cwd(), ...)` sets `fallback_triggered` for every project sharing that config and lists all their tests under a `Vitest setup fallback` reason, which makes the plan useless for impact discovery. no-mistakes resolves a literal relative to the repository root while Vitest resolves it relative to the project's own `root:`; `web-storybook-browser` overrides `root: 'web'`, so the root config's fake-timer guard literal resolves there through a one-line redirect shim (`web/test-helpers/vitest.setup.fake-timer-guard.mts`).

`web-storybook-browser` declares no `setupFiles` of its own. `@storybook/addon-vitest` registers its setup file, which applies `web/.storybook/preview.tsx` and the previews of the addons in `web/.storybook/main.ts`. Storybook 11 throws `SB_ADDON_VITEST_0002` if a Vitest setup file also calls `setProjectAnnotations`, so do not add one. Put custom annotations in `.storybook/preview`. The #10042 flake guards stay in the project config: shared module context (`isolate: false`) and the complete `optimizeDeps.include` list checked by `ci/check-storybook-browser-optimize-deps.mts`.

- The `direct` group holds tests that were themselves changed. Include edited tests alongside the source files in the planner input.
- A two-node reason whose `via` is `["test"]` is the paired source-to-test relationship. Longer reasons with `dependency` steps are broader graph dependents; inspect them with `tests why` before treating a distant test as the source's primary contract.
- "Same-package contract" is a Vouchington review heuristic, not a planner group: prefer returned tests under the changed source's nearest `package.json`, but keep cross-package results whose dependency path describes a real public contract.

## Model quality

Run `pnpm run db:seed:evals` from a checkout with the target database configured and migrations complete. This standalone command works in any environment. It only inserts global sets and cases. It makes no model calls, queues no runs and changes no flags. The development seed (`pnpm run db:seed`) does not load these suites.

### Staging verification

Use a fresh staging database for the frozen band and tool-loop suites. If staging already contains earlier goldens, preserve curator work separately and coordinate a disposable staging reset before seeding. Rerunning the insert-only seed cannot refresh existing cases.

1. A staging schema reset (`schema-reset.mts`, which the deploy runs after a migration is edited in place) loads the sets itself. Its log shows `Golden eval cases inserted: N`. If loading fails, the reset still succeeds and the log shows `Golden eval sets were NOT loaded` with the error. Ordinary deploys and production never load them. For a database that has no sets, run a one-off task from the deployed API image with the command override `["seed-golden-evals.mts"]`. Keep the API entrypoint and staging database configuration. Wait for exit code zero.
2. On a fresh database, verify that the inserted count equals twice the length of `autotaggerGoldenFixtures` plus the lengths of `postClassifierGoldenFixtures`, `communityModerationGoldenFixtures` and `storyChoiceGoldenFixtures` in `@modules/eval-goldens`. The command inserts cases only for newly created sets. A second run reports zero and leaves existing sets, archived cases and curator edits untouched.
3. Confirm `evals.global_enabled` is on in staging (it defaults to on; a developer can turn it off in dynamic config). As an administrator, open `/admin/evals` and verify that `autotagger-agent` and `tagging` each match the autotagger fixture count, and that `post-classifier`, `community-moderation` and `story-clustering-classifier` each match their own fixture counts.
4. Start a full run once for each set with its active prompt. These separate runs make provider calls. Check that each run completes and record the run IDs for the milestone. Production seeding is an explicit one-off operation; it does not change `evals.global_enabled`.

### What the suites measure

The autotagger agent and tagging classifier share the same topic examples. The post classifier uses its production question IDs. Community moderation cases freeze synthetic rule text as their candidates, so they need no community. Story clustering cases freeze an incoming article and its candidate articles. Marketplace and self-promotion cases have high priority because they affect solicitation enforcement. Other post moderation, community rule and story cases have medium priority, and discovery tags have low priority.

The seeded classifier suites accept the middle band for both positive and negative examples. Scores at the upper threshold count as positive. Ordinary binary cases keep strict grading. The autotagger agent searches the frozen synthetic slate and submits candidate IDs through the production tool loop. Verify that attempts record the loop end reason and turn count. A stalled or exhausted conversation fails even when the expected set is empty.

Golden fixtures whose ID ends in `-holdout` are meant to check thresholds that were chosen on the other cases. The seeded cases do not store fixture IDs, so a run scores both groups together; match a case to its fixture by input text before comparing them.

Vitest owns the mock call-efficiency tests and provider smoke tests. Keep their shared golden fixtures when changing eval coverage.
