import { describe, expect, it, vi } from 'vitest'
import * as onErrorModule from '@modules/on-error'
import { enqueueReportJudgementIfContextChanged } from '../judgement-enqueue.mts'

describe('enqueueReportJudgementIfContextChanged', () => {
  it('reports a failed context read instead of rejecting the report request', async () => {
    const reported = Promise.withResolvers<Error>()
    const deadline = setTimeout(() => {
      reported.reject(new Error('Timed out waiting for the report judgement context error'))
    }, 4_000)
    const onErrorSpy = vi
      .spyOn(onErrorModule, 'default')
      .mockImplementation(err => reported.resolve(err))
    try {
      enqueueReportJudgementIfContextChanged('report-id', 'post', 'not-a-uuid')

      expect(await reported.promise).toMatchObject({
        tags: { moderation_enqueue_stage: 'report-judgement' },
        extra: { report_id: 'report-id', entity_type: 'post', entity_id: 'not-a-uuid' },
      })
    } finally {
      clearTimeout(deadline)
      onErrorSpy.mockRestore()
    }
  })
})
