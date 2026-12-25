import { Calibration } from './curve'
import { Results } from './results'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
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
          topicNames: {},
          versions: {},
          score: { pilot: false, verdict: 'undecided', arms: [], targets: [], gap: null },
          failures: ['provider · HTTP 429 · rate_limit_exceeded'],
        }}
      />,
    )
    expect(screen.getByText('provider · HTTP 429 · rate_limit_exceeded')).toBeVisible()
  })
  it('shows topic precision and recall, judge counts and automatic checks', () => {
    render(
      <Results
        run={{
          id: 'r',
          created_at: '2026-01-01',
          status: 'completed',
          verdict: 'met',
          attempts_per_arm: 3,
          arms: [],
        }}
        detail={{
          labels: {},
          topicNames: {
            '0190b6a2-7c3e-7d4a-9f21-5b8e4c1d2a90': { name: 'News' },
            feed: { name: 'Title (https://feed.example.com/rss)', topic_type: 'rss_feed' },
          },
          versions: { a: '2026-01-01' },
          failures: [],
          score: {
            pilot: false,
            verdict: 'met',
            targets: [],
            gap: null,
            arms: [
              {
                promptVersionId: 'a',
                rates: null,
                cases: [],
                topics: [
                  { topic: '0190b6a2-7c3e-7d4a-9f21-5b8e4c1d2a90', precision: 0.5, recall: null },
                  { topic: 'feed', precision: 1, recall: 1 },
                ],
                rubric: [
                  { source: 'judge', rule: 'accuracy', passed: 2, total: 3, critical: true },
                  { source: 'deterministic', rule: 'length', passed: 3, total: 3, critical: false },
                ],
              },
            ],
          },
        }}
      />,
    )
    expect(screen.getByText('Full run · Met')).toBeVisible()
    expect(screen.getByText(/News · Precision 50.0% · Recall —/)).toBeVisible()
    expect(screen.getByText(/^Title · Precision 100.0%/)).toBeVisible()
    expect(screen.queryByText(/feed\.example\.com/)).toBeNull()
    expect(screen.getByText(/Judge · accuracy · 2\/3/)).toBeVisible()
    expect(screen.getByText(/Automatic check · length · 3\/3/)).toBeVisible()
  })
  it('translates the target and the case row of a required case', () => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <Results
          run={{
            id: 'r',
            created_at: '2026-01-01',
            status: 'completed',
            verdict: 'met',
            attempts_per_arm: 1,
            arms: [],
          }}
          detail={{
            labels: { c: 'Case' },
            topicNames: {},
            versions: { a: '2026-01-01' },
            failures: [],
            score: {
              pilot: false,
              verdict: 'met',
              targets: [{ priority: 'required', met: 1, total: 1 }],
              gap: null,
              arms: [
                {
                  promptVersionId: 'a',
                  rates: null,
                  cases: [
                    {
                      id: 'c',
                      priority: 'required',
                      verdict: 'met',
                      passes: 1,
                      attempts: 1,
                      outcomeDependent: false,
                      measurement: null,
                    },
                  ],
                },
              ],
            },
          }}
        />
      </UiLocaleProvider>,
    )
    expect(screen.getByText(/^Obligatoria.*1/)).toBeVisible()
    expect(screen.getByRole('cell', { name: 'Obligatoria' })).toBeVisible()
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
