# OAuth provider testing (local)

[Back to Dev Environment Reference](README.md#oauth-provider-testing)

Sign-in and follow sync with a real provider can be tested locally, but only against a
non-production OAuth app. This page explains the setup and why each choice matters, using GitHub as
the worked example.

## Why separate apps

- Register **one non-production OAuth app per provider** and share it between local worktrees and
  staging. Both can list several redirect URIs on the one app.
- Keep a **separate production app**. Its client secret then never lands on a development machine,
  so a leaked laptop, shell history, or agent transcript cannot expose production sign-in.
- Never put client IDs or secrets in the repository or in docs; they live in your own env file.

## GitHub OAuth App

- **Permissions come from the request, not the app.** A GitHub OAuth App has no permission
  checklist. The `scope` parameter sent at authorize time decides what the user is asked to grant.
- **Register exact redirect URIs.** GitHub allows up to 10 and does not match wildcards. Add
  `https://localhost:<WORKER_PORT>/auth/callback/github` and
  `https://localhost:<WORKER_PORT>/auth/callback/broker` for each worktree that tests sign-in.
- **Run from a worktree whose `WORKER_PORT` stays stable.** The port is part of the redirect URI,
  so a worktree that re-rolls it on re-init breaks the registered URI. Use a herdr worktree, which keeps its saved ports across
  `./dev/initialize`.
- **Leave "Expire user access tokens" off.** The backend stores GitHub refresh tokens but never
  uses them, while the follow sync runs again later with the stored access token. With expiry on,
  that later sync would fail once the token lapses.
