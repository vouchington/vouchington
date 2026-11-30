# Automation Prompts

Automation prompt text lives here. These prompts run locally from operator or agent sessions; no GitHub Actions workflow dispatches them.

## Prompt Surfaces

| Surface              | Source                                                             | Used by                                                                                        |
| -------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Scheduled prompts    | [scheduled/](scheduled/) (indexed in [SCHEDULED.md](SCHEDULED.md)) | Local sessions that an operator schedules                                                      |
| Automation templates | [automation templates](automation/README.md)                       | Subagent prompts the caller fills in and dispatches locally (plan, fix, CI failure, scheduled) |

Automation templates use `{{UPPER_SNAKE_CASE}}` placeholders. The caller substitutes short values inline and supplies multiline or user-provided values from files.

The main-branch fix template is [fix-main.md](automation/fix-main.md), and merge-queue ejections
are triaged with [merge-queue-ejection.md](automation/merge-queue-ejection.md). Both inject the
shared [CI failure core](automation/ci-failure-core.md) as the `CI_FAILURE_CORE` var-file, so they
classify and fix failures by the same rules. Scheduled runs use the
[scheduled prompt template](automation/scheduled-prompt.md) or the
[scheduled issue template](automation/scheduled-issue.md), depending on the selected prompt scope.
See the complete [Scheduled Prompt Catalog](SCHEDULED.md) for all scheduled prompt files and
their scope boundaries; do not maintain a second partial prompt list here.

The shared [scheduled prompt template](automation/scheduled-prompt.md) defines the outcome report
(draft PR, verified no-op, or incomplete).

These templates are Vitest fixtures, not docs-only markdown, so changes under this tree run the tooling test suites ([area test suites](../development/ci.md#area-test-suites)).
