# jscpd Clone-Size and Dead-Code Gates

Source entrypoint: [static-code-analysis/jscpd/README.md](../../../../../static-code-analysis/jscpd/README.md)

[Back to Static Code Analysis](../README.md)

Two separate checks share the released jscpd package and [`.jscpd.json`](../../../../../.jscpd.json), which owns thresholds, formats, ignore globs, dead-code categories, and entry roots.

## Clone size

The configured `similarity` makes jscpd compare JavaScript and TypeScript function pairs by AST similarity, ignoring identifier names and literal values, so a copied function that renames variables or changes literals still counts. Keep a long unique query outside the function so two thin wrappers are not one clone. Code outside a function, and SQL, Bash, and CSS, stay exact-only.

The threshold only moves down. Preview a lower value with `pnpm exec jscpd . --min-lines <N>`, deduplicate or add a reviewed exception, then lower `minLines` here and in `.jscpd.json` in the same change. A preview at lower similarity flags generated suites and parallel product flows, not shared functions to extract.

These globs exclude whole categories where repetition is not hand-maintained duplication:

- `**/migrations/**`: shipped migrations are never edited, so repeated DDL is history, not code to extract.
- `**/fixtures/**`: test data that repeats shapes on purpose.
- `**/route-selectors.generated.mts`: generated output.

## Exceptions

Add the narrowest `**/` glob (ideally one file) to `ignore` in `.jscpd.json`, add a row with the reason dedupe is out of scope and an owner, and delete both when the duplication is removed. `wiring.test.mts` fails when a configured glob is missing from this page or the table lists a glob the config does not.

| Glob                         | Reason                                                                                                                                                          | Owner                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `**/bank-account-fields.tsx` | Parallel bank-account form. Similarity drops field names and literals, so it scores above the threshold against the credit-card form and stays a separate flow. | `web/components/posts` |
| `**/credit-card-fields.tsx`  | Parallel credit-card data-point form, the other half of the bank-account pair above.                                                                            | `web/components/posts` |
