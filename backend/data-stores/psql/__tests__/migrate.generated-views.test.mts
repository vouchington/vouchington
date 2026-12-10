import { probeGeneratedViewRollback } from '@voucha/test-helpers/generated-view-rollback'
import { describe, expect, it, vi } from 'vitest'
import { runViews } from '../migrate.mts'
import type { QueryExecutor } from '../types.mts'
import * as verifiedDisplayName from '../verified-display-name-sql.mts'

describe('generated managed views', () => {
  it('retries the generated user view group and uses the shared verified-name projection', async () => {
    const buildProjection = verifiedDisplayName.verifiedDisplayNameSql
    const sharedProjection = vi
      .spyOn(verifiedDisplayName, 'verifiedDisplayNameSql')
      .mockImplementation(alias => buildProjection(alias).append(' /* shared projection */'))
    const outerStatements: string[] = []
    const transactions: string[][] = []
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }
    const userViews = ['view_embedded_users', 'view_users_public', 'view_users_private']
    let paidMembershipViewExists = false
    const dependencyOrder: string[] = []

    try {
      await runViews({
        forced: true,
        logger,
        writer: recordStatements(outerStatements),
        withTransaction: async handler => {
          const statements: string[] = []
          const result = await handler(
            recordStatements(statements, statement => {
              if (statement.includes('CREATE OR REPLACE VIEW view_current_paid_memberships')) {
                dependencyOrder.push('paid memberships')
                paidMembershipViewExists = true
              }
              if (statement.includes('CREATE OR REPLACE VIEW view_users_private')) {
                dependencyOrder.push('private users')
                if (!paidMembershipViewExists) throw new Error('Missing dependency')
              }
            }),
          )
          transactions.push(statements)
          return result
        },
      })

      const rebuilt = transactions.filter(statements =>
        statements.some(statement =>
          statement.includes('CREATE OR REPLACE VIEW view_embedded_users'),
        ),
      )
      expect(dependencyOrder).toEqual(['private users', 'paid memberships', 'private users'])
      expect(rebuilt).toEqual([
        [
          expect.stringContaining('CREATE OR REPLACE VIEW view_embedded_users'),
          expect.stringContaining('COMMENT ON VIEW view_embedded_users'),
          expect.stringContaining('/* shared projection */ AS verified_display_name'),
          expect.stringContaining('COMMENT ON VIEW view_users_public'),
          expect.stringContaining('/* shared projection */ AS verified_display_name'),
          expect.stringContaining('COMMENT ON VIEW view_users_private'),
        ],
      ])
      expect(sharedProjection.mock.calls).toEqual([['u'], ['users']])
      expect(outerStatements).toEqual([expect.stringContaining('/* dropManagedViews */')])
      for (const view of userViews) expect(outerStatements[0]).toContain(`"${view}"`)
    } finally {
      sharedProjection.mockRestore()
    }
  })

  it('rolls back the earlier generated views in PostgreSQL before retrying the group', async () => {
    const { injected, beforePrivateView, beforeAttempts, committedViews } =
      await probeGeneratedViewRollback()

    expect(injected).toBe(true)
    expect(beforePrivateView[0]).toEqual(['view_embedded_users', 'view_users_public'])
    expect(beforeAttempts).toEqual([[], [], ['view_current_paid_memberships']])
    expect(committedViews).toEqual([
      'view_current_paid_memberships',
      'view_embedded_users',
      'view_users_private',
      'view_users_public',
    ])
  })

  it('stops when a generated view still fails after the raw views have been applied', async () => {
    const cause = new Error('Private user view cannot be created')
    const statements: string[] = []
    const writer = recordStatements(statements, statement => {
      if (statement.includes('CREATE OR REPLACE VIEW view_users_private')) throw cause
    })
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }

    await expect(
      runViews({
        logger,
        writer,
        withTransaction: handler => handler(writer),
      }),
    ).rejects.toMatchObject({
      message: `${cause.message}\nBlocked views: 2025-01-01-view-users.mts`,
      cause,
    })

    expect(
      statements.filter(statement =>
        statement.includes('CREATE OR REPLACE VIEW view_users_private'),
      ),
    ).toHaveLength(2)
    expect(
      statements.filter(statement =>
        statement.includes('CREATE OR REPLACE VIEW view_current_paid_memberships'),
      ),
    ).toHaveLength(1)
  })

  it('surfaces the failing file and cause when view retries are disabled', async () => {
    const cause = new Error('View writer failed')
    const writer = vi.fn<() => Promise<never>>().mockRejectedValue(cause)
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }

    await expect(
      runViews({
        logger,
        writer,
        withTransaction: handler => handler(writer),
        retryBlocked: false,
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('2024-12-00-url-hostnames.sql'),
      cause,
    })
    expect(writer).toHaveBeenCalledOnce()
  })

  it('rejects bound values in view fragments before sending any DDL', async () => {
    const boundFragment = verifiedDisplayName.verifiedDisplayNameSql('u')
    boundFragment.values.push('test')
    const fragment = vi
      .spyOn(verifiedDisplayName, 'verifiedDisplayNameSql')
      .mockReturnValue(boundFragment)
    const writer = vi
      .fn<() => Promise<never>>()
      .mockRejectedValue(new Error('Unexpected migration write'))
    try {
      await expect(runViews({ writer })).rejects.toThrow(
        'User view definitions cannot have parameters',
      )
      expect(writer).not.toHaveBeenCalled()
    } finally {
      fragment.mockRestore()
    }
  })
})

function recordStatements(
  statements: string[],
  onStatement?: (statement: string) => void,
): QueryExecutor {
  return input => {
    if (typeof input !== 'string') throw new TypeError('Expected migration SQL text')
    statements.push(input)
    onStatement?.(input)
    return Promise.resolve({ command: '', fields: [], oid: 0, rowCount: 0, rows: [] })
  }
}
