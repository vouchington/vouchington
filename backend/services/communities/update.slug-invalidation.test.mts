import { describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { createTestUser, insertTestCommunity } from '@voucha/test-helpers'
import { captureAddedPublicationEffectsForScope } from '@voucha/test-helpers/publication-effect-jobs'
import { getCommunity } from './get.mts'
import { updateCommunity } from './update.mts'

describe('community update with a stale loaded community', () => {
  it('commits the newest slug and captures the slug it replaced', async () => {
    const user = await createTestUser({ administrator: true })
    const community = await insertTestCommunity({ createdById: user.id })
    const loaded = await getCommunity(community.id)
    if (!loaded) throw new Error('Missing created community')
    const intermediateSlug = `intermediate-${randomUUID()}`
    await updateCommunity(user, community.id, { slug: intermediateSlug })
    const finalSlug = `final-${randomUUID()}`

    const effects = await captureAddedPublicationEffectsForScope(community.id, () =>
      updateCommunity(user, community.id, { slug: finalSlug }, undefined, { community: loaded }),
    )

    expect((await getCommunity(community.id))?.slug).toBe(finalSlug)
    expect(
      effects.flatMap(effect => effect.keys).filter(key => key.kind === 'identity_community_slug'),
    ).toEqual([{ kind: 'identity_community_slug', textValue: intermediateSlug }])
  })
})
