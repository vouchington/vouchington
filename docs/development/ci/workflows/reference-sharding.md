# Sharding

Shard jobs so every leaf job stays within its runtime budget. These are performance budgets
monitored by the scheduled issue audit, never `timeout-minutes` values or CI failure thresholds.
The repo favors fewer, longer-running shards over many short ones: build and startup overhead is
fixed per shard, so splitting further buys little wall-clock time while burning more runner
capacity.

The full-stack integration suite is matrix-capable so it can be split later without redesigning the
report and artifact contracts, but its build and setup dominate its runtime, so file-count fan-out
would only duplicate that work.

Playwright shards are sized from the runnable spec count with a per-spec time heuristic, not a
per-spec SLA. The step runs the suite through the published `vouchington-tooling` bounded runner
because `timeout-minutes` did not reap a hung Playwright process group, so a hung shard ran until
the job cap and GitHub dropped the log. The bounded runner kills the group and lets the step exit,
which keeps the failure log and failure artifacts.

Backend-unit reserves its first shard for the statement budget project whenever one of its files
runs, and runs that whole project there. A budget count that depends on neighbouring rows then
reproduces the same way in pull requests, merge groups and main, and the budget fixtures can hold
future-dated and far-past rows that other suites' ordered reads must not see. A full suite reserves
one shard of its matrix instead of adding a job. A selection with budget and other files is sized
from the other files and adds the reserved shard, up to the matrix limit. Forward-clock runs the
project in its own matrix entry for the same reason.
