import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Response } from 'undici'
import { fetchStructuredDecisionProvider } from '@modules/structured-decisions/transport'
import { claimClassifierRun, reserveClassifierRun } from '@services/classifier-runs'
import { createPostClassifierRunAdapter } from '@services/post-classifier'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import {
  insertTestImage,
  insertTestPostImage,
  setPostLLMModerationContentSha256,
} from '@voucha/test-helpers'
import { withRealClassifierClock } from '@voucha/test-helpers/classifier-retention-clock'
import {
  createApprovedClassifierPost,
  initializePostClassifierExecutionTests,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import {
  decisionResponseBody,
  readAskedQuestions,
} from '@voucha/test-helpers/structured-decision-dialect'
import { createPostClassifierRegistration } from '../classifier-run-post-classifier.mts'

vi.mock<typeof import('@modules/structured-decisions/transport')>(
  import('@modules/structured-decisions/transport'),
  async original => ({
    ...(await original()),
    fetchStructuredDecisionProvider: vi.fn<typeof fetchStructuredDecisionProvider>(),
  }),
)

describe('C5 post classifier with an unpublished image', () => {
  let release: (() => Promise<void>) | undefined
  beforeAll(async () => {
    release = await initializePostClassifierExecutionTests()
  })
  beforeEach(() => {
    vi.stubEnv('GEMINI_API_KEY', 'test-provider-key')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.mocked(fetchStructuredDecisionProvider).mockReset()
  })
  afterAll(async () => release?.())

  it('does not return stale when the post has an attached unpublished image', async () => {
    const { user, post } = await createApprovedClassifierPost(['self-promotion'])
    const imageId = await insertTestImage(user.id)
    await insertTestPostImage({ postId: post.id, imageId, caption: 'Receipt screenshot' })
    const loaded = await getPostModerationInput(post.id, { readOnly: false })
    if (!loaded) throw new Error('missing post classifier unpublished-image fixture')
    const inputSha256 = createPostModerationContent(loaded).content_sha256
    await setPostLLMModerationContentSha256(post.id, inputSha256)

    const adapter = createPostClassifierRunAdapter()
    const subject = { postId: post.id, rssFeedItemId: null } as const
    const reserved = await withRealClassifierClock(() => reserveClassifierRun(adapter, subject))
    if (reserved.kind !== 'reserved') throw new Error(`Unexpected reservation: ${reserved.kind}`)
    const claim = await claimClassifierRun(adapter, {
      runId: reserved.run.runId,
      subject,
      inputSha256,
      configurationSha256: reserved.run.configurationSha256,
      leaseSeconds: 60,
    })
    if (claim.kind !== 'claimed') throw new Error(`Unexpected claim: ${claim.kind}`)

    vi.mocked(fetchStructuredDecisionProvider).mockImplementationOnce(async (_url, init) => {
      const ids = Object.keys(readAskedQuestions(init))
      return Response.json(
        decisionResponseBody(init, {
          id: 'decision-unpublished-image',
          usage: { input_tokens: 12, output_tokens: 0, cost: 0 },
          answers: ids.map(id => ({ id, type: 'noul', noul: 0.1 })),
        }),
      )
    })

    const registration = createPostClassifierRegistration()
    const outcome = await registration.execute(claim.lease, {
      maxAttempts: 3,
      signal: AbortSignal.timeout(30_000),
    })

    expect(outcome).toBe('persisted')
    expect(fetchStructuredDecisionProvider).toHaveBeenCalledTimes(1)
  })
})
