import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser, setImageOpenAIModerationResults } from '@voucha/test-helpers'
import { insertTestImage } from '@voucha/test-helpers/entities/images-insert'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { upsertImageOpenAIModeration } from '../images.mts'

describe('upsertImageOpenAIModeration', () => {
  it('looks up the image to moderate on the primary, so lag cannot skip a new upload', async () => {
    const { pools } = await observeTestPostgresQueryPools('/* getImageByIdFromPrimary */', () =>
      upsertImageOpenAIModeration(randomUUID()),
    )
    expect(pools).toEqual(['write'])
  })

  it('checks for a stored result on the primary, so lag cannot repeat the paid call', async () => {
    const imageId = await insertTestImage((await createTestUser()).id)
    await setImageOpenAIModerationResults(imageId, [], false)
    const { pools, result } = await observeTestPostgresQueryPools(
      '/* isImageOpenAIModerationUpToDate */',
      () => upsertImageOpenAIModeration(imageId),
    )
    expect(pools).toEqual(['write'])
    expect(result).toMatchObject({ skipped: true, reason: 'already_moderated' })
  })
})
