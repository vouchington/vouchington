import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSpendCapFields } from '../services/ai-usage/index.mts'
import {
  releaseCurrentClassifierUsage,
  withCurrentClassifierUsage,
  withSeededClassifierUsage,
} from './classifier-current-usage.mts'

describe('classifier usage fixture', () => {
  afterEach(releaseCurrentClassifierUsage)

  it('preserves the next classifier clock and spend cap when an interrupted seed resumes', async () => {
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const interrupted = withSeededClassifierUsage(
      () => {
        started.resolve()
        return resume.promise
      },
      async () => {
        throw new Error('An interrupted seed must not reach the run callback')
      },
    )
    await started.promise
    releaseCurrentClassifierUsage()

    await withCurrentClassifierUsage(async () => {
      const now = Date.UTC(2030, 0, 1)
      vi.setSystemTime(now)
      const cap = getSpendCapFields()
      expect(cap.enabled).toBe(false)

      resume.resolve()
      await expect(interrupted).rejects.toMatchObject({ name: 'AbortError' })
      expect(Date.now()).toBe(now)
      expect(getSpendCapFields()).toEqual(cap)
    })
  })
})
