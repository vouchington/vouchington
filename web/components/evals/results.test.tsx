import { Calibration } from './curve'
import { Results } from './results'
import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'

describe('Evaluation results', () => {
  it('shows the provider failure when the run has no graded attempts', () => {
    render(
      <Results
        run={{
          id: 'r',
          created_at: '2026-01-01',
          status: 'failed',
          verdict: 'undecided',
          attempts_per_arm: 3,
          arms: [],
        }}
        detail={{
          labels: {},
          versions: {},
          score: { pilot: false, verdict: 'undecided', arms: [], targets: [], gap: null },
          failures: ['provider · HTTP 429 · rate_limit_exceeded'],
        }}
      />,
    )
    expect(screen.getByText('provider · HTTP 429 · rate_limit_exceeded')).toBeVisible()
  })
  it('explains why a partial sample cannot be applied', () => {
    render(
      <Calibration
        curve={{
          reason: 'incomplete_sample',
          lower: [],
          upper: [],
          precisionFloor: 0.9,
          suggestion: null,
        }}
        apply={vi.fn<(candidate: string) => void>()}
      />,
    )
    expect(screen.getByText(/Some cases are missing/).textContent).toContain('Run the suite again')
    expect(screen.queryByRole('button', { name: /Apply suggested/ })).toBeNull()
  })
})
