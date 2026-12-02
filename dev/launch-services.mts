import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHerdrRun, HerdrError, type HerdrRun } from './herdr-client.mts'
import { launchServers } from './herdr-servers.mts'

const worktreeRoot = resolve(import.meta.dirname, '..')
const usage = 'Usage: ./dev/servers [--focus] [-v|--verbose]\n'

export type LaunchCliDeps = {
  env?: NodeJS.ProcessEnv
  herdr?: HerdrRun
  prepare?: () => number
  isMain?: () => boolean
  root?: string
  out?: (text: string) => void
  err?: (text: string) => void
}

export function launchCli(args: readonly string[], deps: LaunchCliDeps = {}): number {
  const env = deps.env ?? process.env
  const root = deps.root ?? worktreeRoot
  const out = deps.out ?? ((text: string) => process.stdout.write(text))
  const err = deps.err ?? ((text: string) => process.stderr.write(text))
  if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
    out(usage)
    return 0
  }
  let focus = false
  let verbose = false
  for (const arg of args) {
    if (arg === '--focus' && !focus) focus = true
    else if ((arg === '-v' || arg === '--verbose') && !verbose) verbose = true
    else {
      err(`Unknown or repeated option: ${arg}\n${usage}`)
      return 2
    }
  }
  if (env.HERDR_ENV !== '1') {
    err('Dev servers run as herdr tabs. Run ./dev/servers from a herdr pane.\n')
    return 1
  }
  if ((deps.isMain ?? (() => isMainCheckout(root)))()) {
    err(mainRefusal)
    return 1
  }
  const preparation = (deps.prepare ?? (() => prepareServices(root)))()
  if (preparation !== 0) return preparation
  try {
    launchServers({
      herdr: deps.herdr ?? createHerdrRun(env.HERDR_BIN || 'herdr'),
      root,
      focus,
      verbose,
      log: line => out(`${line}\n`),
    })
  } catch (err_) {
    err(`${err_ instanceof HerdrError ? `herdr: ${err_.message}` : String(err_)}\n`)
    return 1
  }
  out(`Worker: ${workerUrl(root)}\n`)
  return 0
}

const mainRefusal = `./dev/servers does not run in the main checkout: it would add server tabs to your primary herdr workspace.
Run the dev servers from a herdr worktree instead:
  herdr worktree create --workspace <primary workspace id> --branch <name> --base origin/main --label <label> --no-focus
  cd <the new worktree>
  ./dev/initialize web
  ./dev/servers
`

/** Same test as dev/initialize (worktree_resource_is_main): a real .git directory, not a disposable clone. */
function isMainCheckout(root: string): boolean {
  return (
    spawnSync(
      'bash',
      [
        '-c',
        'source "$1/dev/lib/refuse-on-main.sh" && [ -d "$1/.git" ] && ! is_disposable_checkout_path "$1"',
        'bash',
        root,
      ],
      { stdio: 'ignore' },
    ).status === 0
  )
}

function prepareServices(root: string): number {
  return (
    spawnSync(resolve(root, 'dev/prepare-services'), [], { cwd: root, stdio: 'inherit' }).status ??
    1
  )
}

/** Mirrors dev/service-window: HTTPS when the mkcert certificates exist, else HTTP. */
function workerUrl(root: string): string {
  const env = existsSync(resolve(root, '.env')) ? readFileSync(resolve(root, '.env'), 'utf8') : ''
  const port = /^(?:export\s+)?WORKER_PORT=["']?(\d+)/m.exec(env)?.[1]
  const https =
    existsSync(resolve(root, 'dev/certs/localhost.pem')) &&
    existsSync(resolve(root, 'dev/certs/localhost-key.pem'))
  return `${https ? 'https' : 'http'}://localhost:${port ?? '$WORKER_PORT'}`
}

if (import.meta.main) process.exitCode = launchCli(process.argv.slice(2))
