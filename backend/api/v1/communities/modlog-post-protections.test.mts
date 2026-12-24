import { describe, expect, it } from 'vitest'
import { overridePublication } from '@services/communities/publications/moderate'
import { recordAutomodActionFeedback } from '@services/moderation-training'
import { setPostClearanceStatus } from '@services/post-clearance'
import { recordTestPostModerationDisposition } from '@voucha/test-helpers'
import {
  createPublishedPost,
  removeByAgent,
  readModlog,
  reinstate,
  openAiKey,
} from '@voucha/test-helpers/api/v1/communities/modlog-history-test-support'

describe('GET modlog post facts for protected removals', () => {
  it('says a staff removal is unavailable without its title, except to staff', async () => {
    const post = await createPublishedPost()
    await overridePublication(post.admin, post.community.id, post.postId, {
      action: 'unpublish',
      reasonCode: 'staff_unpublished',
    })

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      title_state: 'unavailable',
      title: null,
      slug: null,
      reinstate_source_key: null,
    })
    expect((await readModlog(post, post.admin)).posts[post.postId]).toMatchObject({
      title_state: 'shown',
      title: post.title,
      can_open: true,
      slug: post.slug,
    })
  })

  it.each(['rejected', 'in_review'] as const)(
    'withholds the title and reinstatement of a post staff marked %s',
    async status => {
      const post = await createPublishedPost()
      const sourceKey = await removeByAgent(post)
      await setPostClearanceStatus(
        post.postId,
        status,
        post.admin.id,
        {},
        {},
        { reasonCode: 'staff_rejected', platformOverride: true },
      )

      const body = await readModlog(post)
      expect(body.posts[post.postId]).toMatchObject({
        title_state: 'unavailable',
        title: null,
        reinstate_source_key: null,
      })
      expect(JSON.stringify(body.posts)).not.toContain(post.slug)
      expect((await reinstate(post, sourceKey)).body).toMatchObject({ applied_action: false })
    },
  )

  it('withholds a sexual_minors rejection, and the endpoint refuses it too', async () => {
    const post = await createPublishedPost()
    const sourceKey = await removeByAgent(post)
    await recordTestPostModerationDisposition({
      postId: post.postId,
      source: 'openai_omni',
      disposition: 'reject',
      reasonCode: 'sexual_minors',
    })
    // With the OpenAI flag labelled, only the sexual_minors guard stands between.
    await recordAutomodActionFeedback({
      communityId: post.community.id,
      sourceKey: openAiKey(post),
      actorUserId: post.owner.id,
      outcome: 'false_positive',
      action: 'label_only',
    })

    const body = await readModlog(post)
    expect(body.posts[post.postId]).toMatchObject({
      title_state: 'unavailable',
      title: null,
      reinstate_source_key: null,
    })
    expect(JSON.stringify(body.posts)).not.toContain(post.slug)
    expect((await reinstate(post, sourceKey)).body).toMatchObject({ applied_action: false })
  })

  it('offers nothing for a proof-deadline removal', async () => {
    const post = await createPublishedPost()
    const sourceKey = await removeByAgent(post)
    await setPostClearanceStatus(
      post.postId,
      'rejected',
      undefined,
      {},
      {},
      { reasonCode: 'proof_deadline_expired' },
    )

    expect((await readModlog(post)).posts[post.postId]).toMatchObject({
      title: post.title,
      reinstate_source_key: null,
    })
    expect((await reinstate(post, sourceKey)).body).toMatchObject({ applied_action: false })
  })
})
