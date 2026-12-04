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
    let userViewAttempts = 0

    try {
      await runViews({
        forced: true,
        logger,
        writer: recordStatements(outerStatements),
        withTransaction: async handler => {
          const statements: string[] = []
          const write = recordStatements(statements)
          const result = await handler((statement, values) => {
            if (typeof statement === 'string') {
              if (statement.includes('CREATE OR REPLACE VIEW view_current_paid_memberships')) {
                paidMembershipViewExists = true
              }
              if (statement.includes('CREATE OR REPLACE VIEW view_users_private')) {
                userViewAttempts++
                if (!paidMembershipViewExists)
                  return Promise.reject(new Error('Missing dependency'))
              }
            }
            return write(statement, values)
          })
          transactions.push(statements)
          return result
        },
      })

      const rebuilt = transactions.find(statements =>
        statements.some(statement =>
          statement.includes('CREATE OR REPLACE VIEW view_embedded_users'),
        ),
      )
      expect(userViewAttempts).toBe(2)
      expect(rebuilt).toEqual([
        expect.stringContaining('CREATE OR REPLACE VIEW view_embedded_users'),
        expect.stringContaining('COMMENT ON VIEW view_embedded_users'),
        expect.stringContaining('/* shared projection */ AS verified_display_name'),
        expect.stringContaining('COMMENT ON VIEW view_users_public'),
        expect.stringContaining('/* shared projection */ AS verified_display_name'),
        expect.stringContaining('COMMENT ON VIEW view_users_private'),
      ])
      expect(sharedProjection.mock.calls).toEqual([['u'], ['users']])
      expect(outerStatements).toEqual([expect.stringContaining('/* dropManagedViews */')])
      for (const view of userViews) expect(outerStatements[0]).toContain(`"${view}"`)
    } finally {
      sharedProjection.mockRestore()
    }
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

function recordStatements(statements: string[]): QueryExecutor {
  return input => {
    if (typeof input !== 'string') throw new TypeError('Expected migration SQL text')
    statements.push(input)
    return Promise.resolve({ command: '', fields: [], oid: 0, rowCount: 0, rows: [] })
  }
}
