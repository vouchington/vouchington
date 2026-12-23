# System Dependencies

Host-level package installation and maintenance are owned by
[vouchington-machines](https://github.com/vouchington/vouchington-machines).
That host-only repository provisions developer machines. Vouchington does not duplicate brew, apt,
cargo, Docker, or runtime installers.

## Product contract

Vouchington expects the host repository to provide these capabilities:

- Node.js matching [`.nvmrc`](../../.nvmrc), pnpm, a current JDK, and the native build
  toolchain.
- Git, herdr, lsof, jq, ripgrep, fd, mkcert, GitHub CLI, and `mise`.
- Docker, PostgreSQL with pgvector and UUIDv7 support, and Playwright system dependencies for the full web stack.
- AWS CLI for diagnostics and the optional OpenTofu CLI when working in the separate
  `vouchington-infra` checkout.
