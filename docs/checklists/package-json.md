# package.json gotchas

Generic dependency and lockfile rules are in the `package-json-checklist` skill; `pnpm run syncpack:lint` and `pnpm run no-mistakes` enforce the manifest policy. Two failures no check explains:

- **`backend/package.json` `workspaces`** — `backend/Dockerfile`'s deploy stages read this array separately from `pnpm-workspace.yaml`, so a missed entry passes install, lint, typecheck and test and only fails at image boot.
- **Stale `node_modules`** — on `ERR_PNPM_VERIFY_DEPS_BEFORE_RUN` or module-not-found errors after a rebase or branch switch, run bare `pnpm install`. Never work around it with `--frozen-lockfile`: that leaves `node_modules` behind the lockfile. The `.husky` post-rewrite, post-merge and post-checkout hooks run the install for you.
