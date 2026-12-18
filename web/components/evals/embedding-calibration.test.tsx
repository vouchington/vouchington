import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { EmbeddingCalibration } from './embedding-calibration'

const pair = {
  id: 'pair',
  left_text: 'River',
  right_text: 'Stream',
  label: null,
  hint: true,
  stale: false,
  rank: 1,
  distance: 0.2,
}
const rate = { rate: 1, confidence95: { low: 0.21, high: 1 } }
const suggestion = {
  threshold: 0.3,
  correct: 1,
  relevant: 1,
  predicted: 1,
  precision: rate,
  recall: rate,
  missedLimit: 0,
  missedThreshold: 0,
  cleared: 1,
}
const current = {
  ...suggestion,
  threshold: 0.1,
  correct: 0,
  predicted: 0,
  precision: null,
  missedThreshold: 1,
  cleared: 0,
}
const report = {
  rateScope: 'sample',
  current: 0.1,
  size: 1,
  floor: 0.8,
  limit: 5,
  topK: 1,
  suggestion,
  points: [current, suggestion],
  rows: [{ ...pair, label: 'same' }],
}
const path = '/api/v1/embedding-calibration'
function click(name: string | RegExp) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('embedding calibration workspace', () => {
  beforeEach(() => {
    get.mockReset()
    post.mockReset()
  })
  it('ignores label shortcuts while the panel is collapsed', async () => {
    get.mockResolvedValueOnce({ ...report, rows: [pair] })
    render(
      <details open>
        <summary>Calibration</summary>
        <EmbeddingCalibration />
      </details>,
    )
    click('Story clustering')
    await screen.findByText('River')
    fireEvent.click(screen.getByText('Calibration'))
    fireEvent.keyDown(document, { key: 's' })
    expect(post).not.toHaveBeenCalled()
  })
  it('confirms a sample by key, inspects both cutoffs and applies the suggestion', async () => {
    get.mockResolvedValueOnce({ ...report, size: 0, rows: [], suggestion: null })
    post
      .mockResolvedValueOnce({ ...report, size: 0, rows: [pair], suggestion: null })
      .mockResolvedValueOnce(report)
      .mockResolvedValueOnce({ ...report, current: 0.3 })
    render(<EmbeddingCalibration />)
    click('Story clustering')
    await screen.findByText('Sample pairs')
    expect(get).toHaveBeenCalledWith(path, { searchParams: { field: 'story_distance' } })
    click('Sample pairs')
    expect(post).toHaveBeenCalledWith(`${path}/samples`, { field: 'story_distance' })
    await screen.findByText('River')
    fireEvent.keyDown(document, { key: 's' })
    await screen.findByText(/Missed by threshold · River/)
    expect(screen.getByText(/Rates and suggestions describe this sample only/)).toBeVisible()
    expect(post).toHaveBeenLastCalledWith(`${path}/labels`, {
      field: 'story_distance',
      label: 'same',
      id: 'pair',
    })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '0.3' } })
    expect(screen.getByText('Errors (0)')).toBeVisible()
    fireEvent.click(screen.getByText('recall at 0.1'))
    expect(screen.getByText('Errors (1)')).toBeVisible()
    click('Apply suggestion')
    await screen.findByText('Threshold saved.')
    expect(post).toHaveBeenLastCalledWith(`${path}/applied-thresholds`, {
      field: 'story_distance',
      threshold: 0.3,
    })
  })
  it('reopens a decision and preserves the review when a write fails', async () => {
    get.mockResolvedValueOnce({
      ...report,
      rows: [...report.rows, { ...pair, id: 'old', stale: true }],
    })
    post.mockRejectedValueOnce(new Error('conflict'))
    render(<EmbeddingCalibration />)
    click('Search ranking')
    await screen.findByText(/Expected results in top 5/)
    fireEvent.click(screen.getByText(/Stale scores/))
    expect(screen.getByText('River · Stream')).toBeVisible()
    fireEvent.click(screen.getByText('Review a label'))
    click(/same · River/)
    click('Different (D)')
    await screen.findByText(/Unable to update/)
    expect(post).toHaveBeenLastCalledWith(`${path}/labels`, {
      field: 'search_distance',
      label: 'different',
      id: 'pair',
    })
    expect(screen.getByText('Stream')).toBeVisible()
  })
})
