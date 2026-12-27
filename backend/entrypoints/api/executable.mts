// Entry of the compiled API executable. The first argument after any `-` flags must name an
// entrypoint (`serve.mts` is the image's default command); anything else fails instead of serving,
// so a command written for Node, such as `--eval`, cannot silently start a server.
import { selectExecutableEntrypoint } from '@modules/utils/executable-entrypoint'
import { applyApiStatementTimeout } from './statement-timeout.mts'

/* v8 ignore start -- process entrypoint exercised by the compiled image smoke tests. */
const ENTRYPOINTS: Record<string, () => Promise<unknown>> = {
  'image-smoke.mts': async () => {
    const { checkImageRuntime } = await import('@modules/utils/image-smoke')
    checkImageRuntime()
  },
  'healthcheck.mts': () => import('./healthcheck.mts'),
  'migrate.mts': () => import('./migrate.mts'),
  'schema-reset.mts': () => import('./schema-reset.mts'),
  'seed-golden-evals.mts': async () => {
    const { runGoldenEvalSeed } = await import('./seed-golden-evals.mts')
    await runGoldenEvalSeed()
  },
  'serve.mts': () => import('./serve.mts'),
  'valkey-admin.mts': () => import('./valkey-admin.mts'),
  'verify-ipv6-egress.mts': () => import('./verify-ipv6-egress.mts'),
}

const { entrypoint, argv } = selectExecutableEntrypoint(process.argv, Object.keys(ENTRYPOINTS))
process.argv = argv
// Before the server's imports, which create the database pools.
if (entrypoint === 'serve.mts') applyApiStatementTimeout()
await ENTRYPOINTS[entrypoint]!()
/* v8 ignore stop */
