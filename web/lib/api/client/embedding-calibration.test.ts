import { post } from '@/test-helpers/lib/api/eval-requests'
import { describe, expect, it } from 'vitest'
import { fetchCalibration } from './embedding-calibration'

describe('embedding calibration client', () => {
  it('sends the selected similarity threshold without converting it to a distance', async () => {
    await fetchCalibration('spam_similarity', { action: 'apply', threshold: 0.98 })
    expect(post).toHaveBeenCalledWith('/api/v1/embedding-calibration', {
      field: 'spam_similarity',
      action: 'apply',
      threshold: 0.98,
    })
  })
})
