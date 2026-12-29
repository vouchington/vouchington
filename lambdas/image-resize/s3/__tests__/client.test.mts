import { describe, expect, it } from 'vitest'
import { createS3Client } from '../client.mts'

describe('S3 defaults', () => {
  it('keeps the region and default addressing without the local preload', async () => {
    const client = createS3Client({ region: 'eu-west-1', bucket: 'images' })
    expect(await client.config.region()).toBe('eu-west-1')
    expect(client.config.forcePathStyle).toBe(false)
    expect(client.config.endpoint).toBeUndefined()
  })
})
