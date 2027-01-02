# Vouchington

- **One current contract:** Prelaunch: never add, keep or request compatibility paths for
  historical stored data, payloads or schemas; rewrite producers, consumers and the
  canonical schema together and remove replaced paths. Keep external protocols, security key
  rotation, exact replay envelopes where those contracts actually require them, and fresh-bootstrap
  safety. Native clients are prelaunch too: API changes need not stay compatible with them, and
  they catch up after the API changes. Add fields, codes and copy with pending native claims
  ([client issues](https://github.com/vouchington/vouchington-clients/issues)).
- CI jobs finish within 10 minutes. When a job times out, look at its step times first. If it is healthy and only its own limit is too tight, raise that limit, up to 10 minutes. If it would run longer than 10 minutes, cut or shard its work; never raise a timeout or an allow-list cap past 10. The one exception is work that cannot be split, such as a Docker image build: its cap may be set above 10 minutes, sized to its measured time. Tests can always be sharded.
- Non-main databases and Valkey are disposable; main's shared database is guarded.
- Tests and Playwright seeds create at most 100 rows of any one kind (items, story members,
  followers); that covers pagination. To test a cap or boundary, lower the cap in the test with a
  dynamic config override instead of seeding past it. Volume and plan-scale checks belong in EXPLAIN ANALYZE
  scenarios (`backend/scripts/explain-analyze`), never in the shared test database, where large
  fixtures slow unrelated tests.
- Git: run each git command alone: plain `git` in the checkout you are in, `git -C <path>` only for
  another one, never `cd <path> &&`. Claude Code sandboxes `git -C`, so it cannot fetch or push.
  Rebase with `./dev/rebase-onto-main` (`--stack` for a stack); agy, which must ask before running it, runs
  `git fetch origin main` then `git rebase origin/main`. Recover with `git rebase --abort`, not
  `git reset --hard`.
- Never reshape code only to satisfy a static analyzer; record the exception with its reason and file the analyzer gap upstream. An exception, allowance, or baseline count is not an outcome: a PR that removes one says what it was hiding, or that it hid nothing.
- No local parsing of code or SQL: no AST walks, tokenizers, or regexes that extract code structure;
  ask a human first. Use an ast-grep or `no-mistakes` rule. New parsing and generic Oxlint plugins go
  in `no-mistakes`, with Vouchington names as configuration; ast-grep and Oxlint rules and Vouchington-only
  plugins may live here. Add no checks to `vouchington-tooling`: we are moving off it.
- Local skills live in `.agents/skills/<name>/SKILL.md` (new ones named `vouchington-*`) and are
  linked with `pnpm exec vouchington link-skill <name> --source-root .agents/skills --target-root .claude/skills`;
  never vendor or adapt upstream skills.
- [Docs](docs/README.md) hold why, impact, architecture, runbooks, and unenforced invariants.
