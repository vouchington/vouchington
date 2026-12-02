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
  checklist. The `scope` parameter sent at authorize time decides what the user is asked to grant;
  the web client sends it from `web/hooks/use-github-auth.ts` and the backend builds it in
  `backend/services/oauth/authorization-provider-url.mts`. Change scopes there, not in GitHub.
- **Register exact redirect URIs.** GitHub allows up to 10 and does not match wildcards. Add
  `https://localhost:<WORKER_PORT>/auth/callback/github` and
  `https://localhost:<WORKER_PORT>/auth/callback/broker` for each worktree that tests sign-in.
- **Run from a worktree whose `WORKER_PORT` stays stable.** The port is part of the redirect URI,
  so a worktree that re-rolls it on re-init breaks the registered URI. Use a herdr worktree (see
  [Starting Services](reference-starting-services.md)), which keeps its saved ports across
  `./dev/initialize`.
- **Leave "Expire user access tokens" off.** The backend stores GitHub refresh tokens but never
  uses them, while the follow sync runs again later with the stored access token. With expiry on,
  that later sync would fail once the token lapses.

## Local configuration

Put the credentials as `export` lines in `~/voucha.env`. Every worktree's `.env` sources that file,
so they apply to all worktrees without being committed:

```bash
export GITHUB_CLIENT_ID=...
export GITHUB_CLIENT_SECRET=...
```

Re-run `./dev/initialize web`, then restart the servers.

The `github_oauth_enabled` flag in the api-egress-proxy DynamicConfig only chooses whether GitHub
calls go through the proxy. Off means direct calls, which is fine locally.

## Verify

1. `GET /api/v1/auth/oauth/providers` lists `github`.
2. Sign in with GitHub through `https://localhost:$WORKER_PORT`.
3. The `github_accounts` table has a row for the user, and the `github_friends` count matches the
   account's following count on GitHub.
