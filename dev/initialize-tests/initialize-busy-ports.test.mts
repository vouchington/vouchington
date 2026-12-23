import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

import { stubBusyPorts, initializeBashArgs, makeWorktreeDir } from '../test-helpers/initialize.mts'

const execFileAsync = promisify(execFile)

describe('initialize busy ports', () => {
  it('detects a saved port occupied by a real loopback listener', async () => {
    await using listener = createServer()
    listener.listen(0, '127.0.0.1')
    await once(listener, 'listening')
    const address = listener.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')

    const script = `
      IS_MAIN=true
      unset VALKEY_CONTAINER
      VALKEY_PORT=${address.port}
      replace_busy_ports VALKEY_PORT
    `
    await expect(execFileAsync('bash', initializeBashArgs(script))).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining(
        `Main Valkey port ${address.port} is in use by another listener`,
      ),
    })
  })

  it('passes no saved ports on fresh initialization under nounset', async () => {
    const cwd = await makeWorktreeDir('fresh')
    const script = `
      set -u
      IS_MAIN=false
      WORKTREE_DIR=fresh
      replace_busy_ports() { echo "saved=$#"; }
      assign_worktree_ports
    `
    const { stdout } = await execFileAsync('bash', initializeBashArgs(script), { cwd })
    expect(stdout).toContain('saved=0')
  })

  it.each(['saved', 'partial', 'adopted'])('rejects a busy %s main Valkey port', async source => {
    const cwd = await makeWorktreeDir('main-valkey')
    const port = 57968
    if (source !== 'adopted') {
      const core = source === 'saved' ? 'PORT=3900\nNEXT_PORT=3901\nIMAGE_LAMBDA_PORT=3903\n' : ''
      await writeFile(join(cwd, '.env'), `${core}VALKEY_URL=redis://localhost:${port}\n`)
    }
    const script = `
      ${stubBusyPorts(port)}
      IS_MAIN=true
      WORKTREE_DIR=main
      VALKEY_CONTAINER=voucha-valkey
      docker() { case "$*" in *HostConfig*) echo ${port} ;; esac; }
      assign_worktree_ports
    `
    await expect(execFileAsync('bash', initializeBashArgs(script), { cwd })).rejects.toMatchObject({
      code: 1,
      stderr: `Error: Main Valkey port ${port} is in use by another listener. Stop the conflicting process or container and rerun ./dev/initialize.\n`,
    })
  })

  it('keeps a dev server listening in this checkout', async () => {
    const port = 3900
    const script = `
      ${stubBusyPorts(port)}
      # Report this shell as the listener so the real checkout ownership check runs.
      lsof() {
        case "$*" in
          *-iTCP:${port}*) echo "$$" ;;
          *"-p $$ -d cwd"*) echo "n$(pwd -P)" ;;
          *) return 1 ;;
        esac
      }
      BACKEND_PORT=${port}
      INSPECTOR_PORT=3904
      STORYBOOK_PORT=6006
      replace_busy_ports BACKEND_PORT
      echo "$BACKEND_PORT"
    `
    const { stdout } = await execFileAsync('bash', initializeBashArgs(script))
    expect(stdout.trim()).toBe(String(port))
  })

  it('replaces a busy Worker port in generated origins and keeps the owned Valkey mapping', async () => {
    const cwd = await makeWorktreeDir('busy-worker')
    const worker = 3902
    const valkey = 6388
    await mkdir(join(cwd, 'dev/certs'), { recursive: true })
    for (const file of ['localhost.pem', 'localhost-key.pem']) {
      await writeFile(join(cwd, 'dev/certs', file), 'cert')
    }
    await writeFile(
      join(cwd, '.env'),
      `export PORT=3900
export NEXT_PORT=3901
export VALKEY_URL=redis://localhost:${valkey}
export WORKER_PORT=${worker}
export IMAGE_LAMBDA_PORT=3903
`,
    )
    const script = `
    ${stubBusyPorts(worker, valkey)}
    lsof() { return 1; }
    IS_MAIN=false
    WORKTREE_DIR=busy-worker
    DB_NAME=voucha-busy-worker
    VALKEY_CONTAINER=voucha-valkey-test
    docker() { [[ "$1" == inspect && "$4" == "$VALKEY_CONTAINER" ]] && echo ${valkey}; }
    assign_worktree_ports
    CF_WORKER_SECRET=secret
    API_KEY_CHECKSUM_SECRET=checksum
    VOUCHA_OTP_TOKEN_HASH_SECRET=otp
    VOUCHA_STORED_SECRET_ENCRYPTION_KEYS=keys
    FINAL_WEB_PUSH_PUBLIC_KEY=public
    FINAL_WEB_PUSH_PRIVATE_KEY=private
    FINAL_WEB_PUSH_SUBJECT=mailto:tests+https@voucha.ai
    MODE=backend
    write_worktree_env
    write_web_env_local
  `
    const { stdout } = await execFileAsync('bash', initializeBashArgs(script), {
      cwd,
      env: { ...process.env, HOME: dirname(cwd) },
    })
    const env = await readFile(join(cwd, '.env'), 'utf8')
    const replacement = Number(/^export WORKER_PORT=(\d+)$/m.exec(env)?.[1])
    expect(replacement).toBeGreaterThan(0)
    expect(replacement).not.toBe(worker)
    expect(stdout).toContain(`WORKER_PORT ${worker} is in use, changed to ${replacement}`)
    expect(env).toContain(`export VALKEY_URL=redis://localhost:${valkey}\n`)
    const origin = `https://localhost:${replacement}`
    expect(env).toContain(`export CF_WORKER_ROUTE=${origin}\n`)
    expect(env).toContain(`export SITEMAP_BASE_URL=${origin}\n`)
    expect(await readFile(join(cwd, 'web/.env.local'), 'utf8')).toContain(
      `NEXT_PUBLIC_ASSET_PREFIX=${origin}\n`,
    )
  })

  it('replaces a busy Valkey port when the owned container publishes a different port', async () => {
    const cwd = await makeWorktreeDir('busy-valkey')
    const valkey = 6388
    const inspector = 3904
    const script = `
    ${stubBusyPorts(valkey, inspector)}
    lsof() { return 1; }
    docker() { echo 6379; }
    VALKEY_CONTAINER=voucha-valkey-test
    VALKEY_PORT=${valkey}
    INSPECTOR_PORT=${inspector}
    STORYBOOK_PORT=6006
    replace_busy_ports VALKEY_PORT INSPECTOR_PORT >/dev/null
    echo "$VALKEY_PORT $INSPECTOR_PORT"
  `
    const { stdout } = await execFileAsync('bash', initializeBashArgs(script), { cwd })
    const [newValkey, newInspector] = stdout.trim().split(' ').map(Number)
    expect(newValkey).toBeGreaterThan(0)
    expect(newInspector).toBeGreaterThan(0)
    expect(new Set([valkey, inspector, newValkey, newInspector]).size).toBe(4)
  })
})
