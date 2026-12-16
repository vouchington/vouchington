# Eval run retention

Publication commits the terminal run, its arms and attempts, and consumption of the pending
request together. The dedicated `eval-retention` queue activates one sweep at a time across
worker replicas and isolates sustained retention work from interactive eval jobs. The schedule
starts a sweep every 15 minutes, including when both eval gates are off. Each traversal walks
a fixed UUID range, with its cursor in the job data. The
`evals.retirement_set_page_size` setting caps the number of sets checked per scan page.

Each traversal visits an eligible set once, hides its oldest excess run when no retirement is already
pending, and drains a single page. It then advances to the next set. A productive traversal starts
a new pass with a fresh upper bound. A pass with zero deletes finishes.
Each delivery deletes up to `evals.retirement_child_page_size` attempt, verdict or frozen label rows
(default 500, maximum 1,000), one empty arm, or one empty run. A full-size run holds up to ten arms of
30,000 attempts each. At the default page size, it takes 600 attempt pages, up to 600 verdict pages, ten empty-arm
deletions, enough pages to drain its frozen labels, and one run deletion. A cap increase changes
which runs can start retirement. A run already hidden by retirement drains to completion.

A cap reduction first reaches idle sets on the next sweep, within 15 minutes plus queue and
scan time. Each later traversal can remove another page from each affected set. A full-size run
therefore needs up to 1,211 productive visits plus its label pages at the default page size. Multiple
excess runs need the sum of their page counts. An earlier set contributes one page per traversal regardless of
its backlog. Failed or lost jobs are recovered by the next sweep. Publication creates
the entire run in one transaction, and no process appends to a published run. The retirement
marker is permanent and concurrent deletes can only shrink the eligible rows. This lets
the sweep use conditional writes at READ COMMITTED without explicit row or advisory locks.

| Failure mode                                | Observable state                                                   | Recovery                                    | Replay guarantee                           |
| ------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------- | ------------------------------------------ |
| A delivery stops after hiding a run         | History omits the run and PostgreSQL retains the retirement marker | The next delivery or sweep finds the marker | Cleanup only touches hidden runs           |
| A delete commits before the cursor is saved | The deleted rows are absent                                        | Read the next page or empty parent          | Parent deletes still require zero children |
| The set is deleted concurrently             | Its history is gone                                                | Advance the cursor past that set            | A replay cannot recreate history           |
| Queue data is lost                          | Excess or partially drained runs remain in PostgreSQL              | The next schedule starts a fresh traversal  | Previously completed pages stay deleted    |
