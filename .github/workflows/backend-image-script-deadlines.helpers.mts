import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

export const backend = resolve('.github/actions/build-backend-images')
const fixtures: string[] = []

export function createFixture() {
  const root = mkdtempSync(join(tmpdir(), 'image-script-deadlines-'))
  fixtures.push(root)
  mkdirSync(join(root, 'bin'))
  return root
}

export function executable(root: string, name: string, lines: string[]) {
  writeFileSync(join(root, 'bin', name), `#!/usr/bin/env bash\n${lines.join('\n')}\n`, {
    mode: 0o755,
  })
}

export function environment(root: string, env: Record<string, string>) {
  return {
    ...process.env,
    FIXTURE: root,
    RUNNER_TEMP: root,
    ...env,
    PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
  }
}

export function removeFixtures() {
  for (const root of fixtures.splice(0)) rmSync(root, { recursive: true, force: true })
}

// A docker that serves every smoke step. An attached run whose arguments contain HANG ignores
// SIGTERM, like a container whose PID 1 has no handler; one containing FAIL exits 3.
export function fakeSmokeTools(root: string) {
  const diagnostic = {
    environment: 'test',
    operation: 'diagnose',
    schemaVersion: 1,
    timestamp: '2026-01-01T00:00:00.000Z',
    memory: Object.fromEntries(
      `lazyfreePendingObjects maxmemoryBytes memFragmentationRatio usedMemoryBytes
      usedMemoryDatasetBytes usedMemoryPeakBytes usedMemoryRssBytes`
        .split(/\s+/)
        .map(key => [key, 1]),
    ) as Record<string, number | string>,
    observedFlushTargetKeyCounts: Object.fromEntries(
      'blooms caches dynamic-config queues rate-limiter recently-viewed sessions unclassified'
        .split(' ')
        .map(key => [key, 0]),
    ),
  }
  diagnostic.memory.maxmemoryPolicy = 'noeviction'
  writeFileSync(join(root, 'diagnostic.json'), JSON.stringify(diagnostic))
  executable(root, 'docker', [
    'case "$1" in',
    '  run)',
    '    name=; previous=',
    '    for arg in "$@"; do [ "$previous" != --name ] || name=$arg; previous=$arg; done',
    '    if [ -n "${HANG:-}" ] && [[ "$*" == *"$HANG"* ]]; then',
    '      echo "$name" > "$FIXTURE/hung"; echo "$$" > "$FIXTURE/hung-pid"; trap "" TERM; echo WAITING >&4; exec 4>&- /bin/sleep 30',
    '    fi',
    '    if [ -n "${FAIL:-}" ] && [[ "$*" == *"$FAIL"* ]]; then exit 3; fi',
    '    case "$*" in',
    '      *diagnose*) cat "$FIXTURE/diagnostic.json" ;;',
    "      *--eval*) echo 'Unknown executable command'; exit 1 ;;",
    '    esac ;;',
    '  inspect) if [[ "$*" == *ExitCode* ]]; then echo 0; else echo true; fi ;;',
    '  logs) if [ ! -e "$FIXTURE/removed-$2" ]; then',
    '    if [[ "$2" == voucha-worker-cpu-* ]]; then echo "${WORKER_STARTUP_LOG:-}"; fi',
    '    printf \'%s\\n\' "log of $2" \'Workers: workers loaded.\' \'{"message":"Worker job completed","job_name":"heartbeat"}\' \'API Server: serving\'',
    '  fi ;;',
    '  exec) case "$*" in *PORT=1*) exit 1 ;; *psql*) echo t ;; esac ;;',
    '  rm) for name in "${@:3}"; do',
    '    touch "$FIXTURE/removed-$name"',
    '    # Removing a container ends the client attached to it.',
    '    [ "$name" != "$(cat "$FIXTURE/hung" 2>/dev/null)" ] || kill -9 "$(cat "$FIXTURE/hung-pid")" 2>/dev/null',
    '  done ;;',
    'esac',
  ])
  executable(root, 'curl', [
    'out=; code=',
    'while [ "$#" -gt 0 ]; do case "$1" in -o) out=$2 ;; -w) code=200 ;; esac; shift; done',
    '[ -z "$code" ] || { printf pong > "$out"; printf 200; }',
  ])
}

export function smokeEnvironment(root: string, env: Record<string, string> = {}) {
  return environment(root, {
    GITHUB_ACTION_PATH: backend,
    IMAGE_REPOSITORY: 'local/fixture',
    IMAGE_TAG: 'sha-1',
    ...env,
  })
}

// The step's `timeout` signals the script's process group and kills it after a grace period. The
// test signals the group itself, because the exit status of a signalled `timeout` differs between
// GNU coreutils and uutils, and uses a shorter grace than the step's 5 s. A fake reports that it is
// waiting on descriptor 4, because a script may redirect its output.
export async function terminateWhileWaiting(script: string, env: NodeJS.ProcessEnv) {
  const child = spawn('/bin/bash', [join(backend, script), 'fixture-image', 'never logged'], {
    detached: true,
    env,
    stdio: ['ignore', 'pipe', 'pipe', 'ignore', 'pipe'],
  })
  let output = ''
  let signalled = false
  let kill: NodeJS.Timeout | undefined
  const signal = (name: string) => spawnSync('kill', ['-s', name, '--', `-${child.pid}`])
  const read = (chunk: Buffer) => {
    output += chunk.toString()
  }
  child.stdout!.on('data', read)
  child.stderr!.on('data', read)
  child.stdio[4]!.once('data', () => {
    signalled = true
    signal('TERM')
    kill = setTimeout(signal, 2000, 'KILL')
  })
  const status = await new Promise(done => {
    child.on('close', done)
  })
  clearTimeout(kill)
  return { output, signalled, status }
}

export const removed = (root: string) =>
  readdirSync(root).flatMap(file =>
    file.startsWith('removed-') ? [file.slice('removed-'.length)] : [],
  )
