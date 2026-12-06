# Automation Prompts

Automation prompt text lives here. These prompts run locally from operator or agent sessions; no GitHub Actions workflow dispatches them.

## Prompt Surfaces

| Surface           | Source                                                             | Used by                                   |
| ----------------- | ------------------------------------------------------------------ | ----------------------------------------- |
| Scheduled prompts | [scheduled/](scheduled/) (indexed in [SCHEDULED.md](SCHEDULED.md)) | Local sessions that an operator schedules |

[SCHEDULED.md](SCHEDULED.md) lists every scheduled prompt; do not maintain a second list here.

Prompt files are Vitest fixtures, not docs-only markdown, so changes under this tree run the tooling test suites ([area test suites](../development/ci.md#area-test-suites)).
