import { EditRetry } from '@/lib/edit-retry'
import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTopicRecommendation,
  updateTopicRecommendation,
  type TopicRecommendationMutationInput,
} from '@/lib/api/client/topic-recommendations'
import { submitTopicRecommendation } from '../topic-recommendation-form-submit'

vi.mock(import('@/lib/api/client/topic-recommendations'), () => ({
  createTopicRecommendation: vi.fn<VitestLooseMock>(),
  updateTopicRecommendation: vi.fn<VitestLooseMock>(),
}))

const { toastMock } = vi.hoisted(() => ({
  toastMock: { error: vi.fn<VitestLooseMock>(), success: vi.fn<VitestLooseMock>() },
}))
vi.mock(import('sonner'), () => ({ toast: toastMock }) as unknown as typeof import('sonner'))

const payload = { topic_title: 'Travel', markdown: 'Reason' } as TopicRecommendationMutationInput

function callbacks(isEdit: boolean) {
  return {
    isEdit,
    retry: new EditRetry(),
    saved: { ...payload, markdown: 'Previous' },
    recommendationId: isEdit ? 'recommendation-1' : undefined,
    turnstileToken: 'token',
    t: createTranslator('en-US', enMessages),
    uiLocale: 'en-US',
    onTurnstileReset: vi.fn<() => void>(),
    onIdentityRequired: vi.fn<() => void>(),
    onNavigate: vi.fn<() => void>(),
    onSetSubmitting: vi.fn<(submitting: boolean) => void>(),
  }
}

describe('submitTopicRecommendation errors', () => {
  beforeEach(() => {
    toastMock.error.mockReset()
  })

  it.each([
    ['creating', false],
    ['editing', true],
  ])('names the text limit when %s', async (_case, isEdit) => {
    const tooLong = new ApiError('long', 422, { code: 'POST_MARKDOWN_TOO_LONG', limit: 5000 })
    const save = isEdit ? updateTopicRecommendation : createTopicRecommendation
    vi.mocked(save).mockRejectedValueOnce(tooLong)
    const options = callbacks(isEdit)

    await submitTopicRecommendation(payload, options)

    expect(toastMock.error).toHaveBeenCalledWith('Use 5000 characters or fewer.')
    expect(options.onSetSubmitting).toHaveBeenCalledWith(false)
    expect(options.onNavigate).not.toHaveBeenCalled()
  })

  it.each([
    [
      'DUPLICATE_RECOMMENDATION',
      'A pending recommendation already exists for this topic. Find it and Support it instead.',
    ],
    ['DUPLICATE_TOPIC', 'A topic already exists for "Travel". Check the topic list.'],
  ])('explains %s in local copy and lets the form be sent again', async (code, message) => {
    const error = new ApiError('server text', 409, { code, message: 'server text' })
    vi.mocked(createTopicRecommendation).mockRejectedValueOnce(error)
    const options = callbacks(false)

    await submitTopicRecommendation(payload, options)

    expect(toastMock.error).toHaveBeenCalledExactlyOnceWith(message)
    expect(options.onTurnstileReset).toHaveBeenCalledOnce()
    expect(options.onSetSubmitting).toHaveBeenCalledWith(false)
    expect(options.onNavigate).not.toHaveBeenCalled()
  })
})
