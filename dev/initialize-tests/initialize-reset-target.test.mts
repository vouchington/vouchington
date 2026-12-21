import { describe, expect, it } from 'vitest'

import {
  answerPsql,
  recordDropdbAndCreatedb,
  recordPsqlTarget,
  runRecordedInitialize,
  staleRecentlyViewedTopics,
  stubPsql,
} from '../test-helpers/initialize-db.mts'
import { makeWorktreeDir } from '../test-helpers/initialize.mts'

// Records every psql argument, unlike recordPsqlTarget which keeps only the target and flag.
const recordEveryPsqlCall = `printf 'psql:%s:%s:%s\\n' "\${PGHOST:-}" "\${PGPORT:-}" "$*" >> "$record"`

async function runResetTarget(worktreeDir: string, script: string) {
  return runRecordedInitialize({
    cwd: await makeWorktreeDir(worktreeDir),
    script,
  })
}

describe('initialize reset target safety', () => {
  it('does not treat an explicit local PGHOST as making a remote DATABASE_URL reset safe', async () => {
    const output = await runResetTarget(
      'feature-db-reset-explicit-local-env',
      `
    DATABASE_URL=postgres://dbhost:15432/voucha-feature-db-reset-explicit-local-env
    DB_NAME=voucha-feature-db-reset-explicit-local-env
    PGHOST=localhost
    PGPORT=5432
    ${stubPsql(recordEveryPsqlCall, `printf 't'`)}
    ${recordDropdbAndCreatedb({ withTarget: true })}
    reset_database_if_schema_mismatch >/dev/null
    `,
    )

    expect(output).toBe('')
  })

  it('refuses non-local database initialization without explicit opt-in', async () => {
    const output = await runResetTarget(
      'feature-db-init-non-local',
      `
    DATABASE_URL=postgres://dbhost:15432/voucha-feature-db-init-non-local
    DB_NAME=voucha-feature-db-init-non-local
    ${stubPsql(recordEveryPsqlCall)}
    createdb() { printf 'create:%s:%s:%s\\n' "\${PGHOST:-}" "\${PGPORT:-}" "$1" >> "$record"; }
    ( ensure_database_exists >/dev/null ) || true
    `,
    )

    expect(output).toBe('')
  })

  it('runs stale reset maintenance commands on the DATABASE_URL target with opt-in', async () => {
    const output = await runResetTarget(
      'feature-db-reset-url-target',
      `
    DATABASE_URL=postgres://dbhost:15432/voucha-feature-db-reset-url-target
    DB_NAME=voucha-feature-db-reset-url-target
    PGHOST=localhost
    PGPORT=5432
    VOUCHA_ALLOW_NON_LOCAL_DB_RESET=1
    ${stubPsql(recordPsqlTarget, answerPsql(staleRecentlyViewedTopics))}
    ${recordDropdbAndCreatedb({ withTarget: true })}
    reset_database_if_schema_mismatch >/dev/null
    `,
    )

    expect(output).toContain('drop:dbhost:15432:voucha-feature-db-reset-url-target')
    expect(output).toContain('create:dbhost:15432:voucha-feature-db-reset-url-target')
  })
})

describe('worktree queue cleanup during stale schema reset', () => {
  async function reset(overrides = '') {
    return runResetTarget(
      'feature-queues',
      `
    DATABASE_URL=postgres://localhost/voucha-feature-queues
    DB_NAME=voucha-feature-queues
    VALKEY_CONTAINER=voucha-valkey-feature-queues
    VALKEY_PORT=16379
    VALKEY_WORKER_QUEUE_URL=redis://localhost:16379
    unset DOCKER_HOST
    ${stubPsql(answerPsql(staleRecentlyViewedTopics))}
    ${recordDropdbAndCreatedb()}
    docker() {
      if [ "$1" = context ]; then printf 'unix:///var/run/docker.sock'; return; fi
      printf '%s:%s:%s:%s:%s\\n' "$1" "$2" "$3" "$6" "$9" >> "$record"
      [[ "$7" == *'"MATCH", "glide:{*}:*"'* ]] || return 1
      printf '7'
    }
    ${overrides}
    reset_database_if_schema_mismatch voucha-feature-queues voucha-valkey-feature-queues >> "$record" || echo failed >> "$record"
    `,
    )
  }

  it('clears only after recreation and reports the queue key count and container', async () => {
    const output = await reset()
    expect(output).toContain(
      'exec:voucha-valkey-feature-queues:valkey-cli:EVAL:probe\ndrop:voucha-feature-queues\ncreate:voucha-feature-queues',
    )
    expect(output).toMatch(
      /Reset database .*\nexec:voucha-valkey-feature-queues:valkey-cli:EVAL:clear\n/,
    )
    expect(output).toContain('Cleared 7 queue keys in voucha-valkey-feature-queues')
  })

  it('stops before dropping the database if the client probe fails', async () => {
    const output = await reset(
      'docker() { if [ "$1" = context ]; then echo unix:///var/run/docker.sock; else return 1; fi; }',
    )
    expect(output).toContain('failed')
    expect(output).not.toContain('drop:')
  })

  it('does not clear queues when recreation fails', async () => {
    const output = await reset('createdb() { return 1; }')
    expect(output).toContain('drop:voucha-feature-queues\nfailed')
    expect(output).not.toContain('EVAL:clear')
  })

  it.each(['IS_MAIN=true', 'detect_stale_schema_reason() { :; }'])(
    'leaves Valkey alone when there is no reset (%s)',
    async setup => {
      expect(await reset(setup)).toBe('')
    },
  )

  it.each([
    'VALKEY_CONTAINER=voucha-valkey',
    'VALKEY_CONTAINER=voucha-valkey-another',
    'VALKEY_WORKER_QUEUE_URL=redis://shared:6379',
    'DOCKER_HOST=tcp://remote:2375',
    'DATABASE_URL=postgres://localhost/voucha-shared',
    'DATABASE_URL=postgres://remote/voucha-feature-queues; VOUCHA_ALLOW_NON_LOCAL_DB_RESET=1',
  ])('keeps queue cleanup separate from database reset permission (%s)', async setup => {
    const output = await reset(setup)
    expect(output).toContain('Reset database')
    expect(output).not.toContain('exec:')
  })
})
