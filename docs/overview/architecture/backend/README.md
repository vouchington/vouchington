# Backend

Orientation for `backend/`. Commands, package contracts and helper APIs live in the code and each package's AGENTS.md. This
page says which layer owns what.

## Layers

- **Data stores** (`data-stores/psql`, `data-stores/valkey`): the only code that talks to
  PostgreSQL and Valkey connections. See the [PostgreSQL docs](../../../development/postgresql/README.md).
- **Modules** (`modules/*`): reusable code with no business logic.
- **Services** (`services/*`): business logic. See the [services map](../services/README.md).
- **Queues and workers** (`queues/*`, `workers/*`): enqueue and processing. See the [queues map](../queues/README.md).
- **Agents and MCP** (`agents/*`, `mcp/*`): LLM agents and tool definitions shared by MCP clients and
  internal agents. See [AI agents](../ai-agents/README.md) and [MCP tools](../mcp/README.md).
- **API** (`api/*`): route definitions; thin callers of services.
- **Entrypoints** (`entrypoints/{api,worker-cpu,worker-io}`): process startup. The CPU worker hosts
  CPU-bound processors (native modules, headless browser, image work) and the IO worker hosts
  IO-only queues. Every entrypoint imports `service-registrations` first.
- **Types** (`types/`): shared business-logic types; a type used by one module stays with it.

## Decisions worth knowing

- **AWS delivery separates platform mechanics from application policy.** Published AWS primitives
  own command construction and SDK handler configuration. Provider modules own credentials, routing,
  email identity and audit recipients, and response-body lifetime. Keeping the body timeout at this
  boundary prevents a response that has delivered headers from holding a worker indefinitely.
- **Bluesky OAuth is a confidential client.** Token requests are signed with a private key only the
  app holds, and the public key set is embedded in the served client metadata, so no other client
  can redeem a sign-in issued to Vouchington. Vouchington asks for identity only and revokes the tokens as soon
  as it knows which account signed in.
- **Images ship Bun standalone executables, not a `node_modules` tree.** The image build compiles
  each entrypoint with `bun build --compile`, which embeds the module graph, the native addons, and
  the files the code reads at run time, so a runtime image is one executable plus the shared
  libraries its addons load. The executables are also compiled ahead of time (`aot`), which
  turns their JavaScript into machine code at build time and cuts their startup time and memory.
  An AOT executable only runs code compiled into it, so code it runs must be imported, never
  loaded by path; the worker-cpu image smoke runs sharp and a native embedding batch under it. Bundling
  changes Node semantics the sources rely on: Bun answers a bare `undici` import with a built-in that
  ignores dispatchers, which would drop timeouts and SSRF address pinning. Runtime code therefore
  imports `undici/index.js`, and [the compile script](../../../../backend/scripts/bun-compiler/compile-backend-binaries.mts)
  fails when a bundled module does not. Code that reads a new file at run time must be added to its embedded
  files, which the image smoke tests exercise.

Test project names for focused runs are in the [project name reference](../../../development/reference-project-name-reference.md).
