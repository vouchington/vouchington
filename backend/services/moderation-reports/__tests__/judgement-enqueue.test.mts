import { describe, expect, it, vi } from 'vitest'
import * as onErrorModule from '@modules/on-error'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { enqueueReportJudgementIfContextChanged } from '../judgement-enqueue.mts'

describe('enqueueReportJudgementIfContextChanged', () => {
  it('reports a failed context read instead of rejecting the report request', async () => {
    const reported = Promise.withResolvers<Error>()
    const onErrorSpy = vi
      .spyOn(onErrorModule, 'default')
      .mockImplementation(err => reported.resolve(err))
    try {
      enqueueReportJudgementIfContextChanged('report-id', 'post', 'not-a-uuid')

      const error = await waitForRealGlideEvent(reported.promise, 'report judgement context error')
      expect(error).toMatchObject({
        tags: { moderation_enqueue_stage: 'report-judgement' },
        extra: { report_id: 'report-id', entity_type: 'post', entity_id: 'not-a-uuid' },
      })
    } finally {
      onErrorSpy.mockRestore()
    }
  })
})
