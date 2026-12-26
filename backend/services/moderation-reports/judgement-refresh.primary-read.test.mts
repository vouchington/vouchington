import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { shouldRefreshReportJudgementForEntity } from './judgement-refresh.mts'

describe('shouldRefreshReportJudgementForEntity', () => {
  it.each(['getLatestJudgementForEntity', 'getReportJudgementContextsForEntitiesBatch'])(
    'reads %s on the primary, so lag cannot hide the report that triggered it',
    async marker => {
      const { pools } = await observeTestPostgresQueryPools(`/* ${marker} */`, () =>
        shouldRefreshReportJudgementForEntity('post', randomUUID()),
      )
      expect(pools).toEqual(['write'])
    },
  )
})
