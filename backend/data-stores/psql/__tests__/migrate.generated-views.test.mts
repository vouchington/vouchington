import { probeGeneratedViewRollback } from '@voucha/test-helpers/generated-view-rollback'
import { describe, expect, it, vi } from 'vitest'
import { runViews } from '../migrate.mts'
import type { QueryExecutor } from '../types.mts'
import * as verifiedDisplayName from '../verified-display-name-sql.mts'

describe('generated managed views', () => {
  it('rebuilds the generated user views with the shared verified-name projection', async () => {
    const buildProjection = verifiedDisplayName.verifiedDisplayNameSql
    const sharedProjection = vi
      .spyOn(verifiedDisplayName, 'verifiedDisplayNameSql')
      .mockImplementation(alias => buildProjection(alias).append(' /* shared projection */'))
    const outerStatements: string[] = []
    const transactions: string[][] = []
    const logger = { error: vi.fn<() => void>(), log: vi.fn<() => void>() }
    const userViews = ['view_embedded_users', 'view_users_public', 'view_users_private']

    try {
      await runViews({
        forced: true,
        logger,
        writer: recordStatements(outerStatements),
        withTransaction: async handler => {
          const statements: string[] = []
          transactions.push(statements)
          return handler(recordStatements(statements))
        },
      })

      const userViewTransaction = transactions.find(statements =>
        statements.some(statement =>
          statement.includes('CREATE OR REPLACE VIEW view_embedded_users'),
        ),
      )
      for (const view of userViews) {
        expect(userViewTransaction).toEqual(
          expect.arrayContaining([expect.stringContaining(`CREATE OR REPLACE VIEW ${view}`)]),
        )
        expect(outerStatements).toEqual(
          expect.arrayContaining([expect.stringContaining(`"${view}"`)]),
        )
      }
      for (const view of ['view_users_public', 'view_users_private']) {
        const definition = userViewTransaction?.find(statement =>
          statement.includes(`CREATE OR REPLACE VIEW ${view}`),
        )
        expect(definition).toContain('/* shared projection */ AS verified_display_name')
      }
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
