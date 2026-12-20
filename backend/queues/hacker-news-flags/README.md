# Hacker News flags

The `background` worker runs three retained sweeps. URL changes enqueue a fresh task per URL
and event. Repair and readmission run at dispatch priority on separate lanes. Each lane defaults
to one active job globally and allows up to eight via the background ordering settings.

The flags config sets page size and schedule intervals. Each sweep saves its cursor after
committing a page. Readmission also saves its time window before the first page so retries use
the same cutoff. Only the dedicated `hacker-news` worker makes API calls.
