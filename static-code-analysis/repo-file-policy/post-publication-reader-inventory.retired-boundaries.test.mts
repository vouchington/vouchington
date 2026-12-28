import { describe, expect, it } from 'vitest'
import { checkPostPublicationReaderInventory } from './post-publication-reader-inventory.mts'
import {
  canonicalBuilder,
  inventoryPath,
  makeContext,
} from './post-publication-reader-inventory.test-support.mts'

describe('retired post-publication boundary classifications', () => {
  it.each(['public-boundary', 'direct-boundary', 'descendants-boundary', 'story-posts-boundary'])(
    'rejects retired %s classifications',
    async classification => {
      const errors = await checkPostPublicationReaderInventory(
        makeContext({
          version: 1,
          canonical_builder: canonicalBuilder,
          implemented: [{ path: 'backend/direct.mts', classification }],
          classified_exceptions: [],
        }),
      )
      expect(errors).toContain(
        `${inventoryPath}: implemented has invalid classification ${classification}`,
      )
    },
  )
})
