import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { UiMessagesHydrator } from '@/lib/i18n/ui-messages-hydrator'
import { spyOnPsqlRequestClient } from '@/test-helpers/lib/api/client/psql-request-spy'
import type { PartitionStatusResponseBody } from '@/types/api-responses'
import PostgreSQLPage from './page'

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('./postgresql-header'), () => ({ PostgreSQLHeader: () => <div /> }))
vi.mock(import('./postgresql-status-cards'), () => ({ PostgreSQLStatusCards: () => <div /> }))
vi.mock(import('./sync-articles-card'), () => ({ SyncArticlesCard: () => <div /> }))

type SplitStatus = Pick<
  PartitionStatusResponseBody['tables'][number],
  'first_split_pending' | 'split_refusal'
>

function getStatus(path: string, splitStatus: SplitStatus = {}) {
  return Promise.resolve(
    path === '/api/v1/psql/partitions'
      ? {
          tables: [
            {
              name: 'topic_classifier_results',
              ...splitStatus,
              split_operator: 'classifier',
              estimated_rows: 10,
              minimum_split_rows: 10,
              high_water_rows: 100,
              partition_count: 1,
              partitions: [
                {
                  name: 'topic_classifier_results__default',
                  bound: 'DEFAULT',
                  size_bytes: 0,
                  drop_refusal: null,
                },
              ],
            },
            {
              name: 'user_data_requests',
              split_operator: 'user-data-request',
              estimated_rows: 10,
              minimum_split_rows: 10,
              high_water_rows: 100,
              partition_count: 0,
              partitions: [],
            },
          ],
        }
      : { applied: [], pending: [], total: 0 },
  )
}

class MockEventSource {
  onerror: (() => void) | null = null
  addEventListener() {}
  removeEventListener() {}
  close() {}
}

describe('PostgreSQLPage classifier operator', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('queues a forward split for the DEFAULT-only family without dates', async () => {
    vi.stubGlobal('EventSource', MockEventSource)
    const { get, post } = spyOnPsqlRequestClient()
    get.mockImplementation(path => getStatus(path))
    post.mockResolvedValue({ success: true })
    render(
      <TooltipProvider>
        <PostgreSQLPage />
      </TooltipProvider>,
    )
    const button = await screen.findByRole('button', { name: 'Split future writes' })
    await act(async () => {
      fireEvent.click(button)
    })
    expect(post).toHaveBeenCalledWith('/api/v1/psql/jobs', {
      type: 'createPartitions',
      firstSplit: 'classifier',
    })
  })

  it('explains a timed-out first split in French and preserves PostgreSQL identifiers', async () => {
    vi.stubGlobal('EventSource', MockEventSource)
    const { get } = spyOnPsqlRequestClient()
    get.mockImplementation(path =>
      getStatus(path, { first_split_pending: true, split_refusal: 'validate_timeout' }),
    )
    const catalog = await loadJsonMessages('fr')

    render(
      <UiLocaleProvider uiLocale='fr'>
        <UiMessagesHydrator
          locale='fr'
          catalog={catalog}
        >
          <TooltipProvider>
            <PostgreSQLPage />
          </TooltipProvider>
        </UiMessagesHydrator>
      </UiLocaleProvider>,
    )

    const summary = within(await screen.findByRole('region', { name: 'Taille des partitions' }))
    expect(summary.getByRole('button', { name: 'Scinder les futures écritures' })).toBeDisabled()
    expect(
      summary.getByText(
        'Le délai de validation de la partition a expiré. Relancez la scission après le nettoyage.',
      ),
    ).toBeVisible()
    fireEvent.click(summary.getByText('topic_classifier_results (1)'))
    expect(summary.getByText('topic_classifier_results__default · DEFAULT')).toBeVisible()
    expect(summary.queryByText('validate_timeout')).toBeNull()
  })

  it('sends the selected range and row budget through confirmation to the PSQL job API', async () => {
    vi.stubGlobal('EventSource', MockEventSource)
    const { get: mockGet, post: mockPost } = spyOnPsqlRequestClient()
    mockGet.mockImplementation(path => getStatus(path))
    mockPost.mockResolvedValue({ success: true })

    render(
      <TooltipProvider>
        <PostgreSQLPage />
      </TooltipProvider>,
    )

    const create = await screen.findByRole('button', { name: 'Create classifier range' })
    fireEvent.change(screen.getByLabelText('From (UTC, inclusive)'), {
      target: { value: '2020-02-01' },
    })
    fireEvent.change(screen.getByLabelText('To (UTC, exclusive)'), {
      target: { value: '2020-02-02' },
    })
    fireEvent.change(screen.getByLabelText('Rows per DEFAULT (maximum 5,000)'), {
      target: { value: '100' },
    })
    fireEvent.click(create)

    expect(screen.getByText(/Seal the three classifier result partitions/)).toBeVisible()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    })
    expect(mockPost).toHaveBeenCalledWith('/api/v1/psql/jobs', {
      type: 'createPartitions',
      classifierRange: { fromDate: '2020-02-01', toDate: '2020-02-02', maxDefaultRows: 100 },
    })
  })

  it('confirms the export request range as its own partition action', async () => {
    vi.stubGlobal('EventSource', MockEventSource)
    const { get: mockGet, post: mockPost } = spyOnPsqlRequestClient()
    mockGet.mockImplementation(path => getStatus(path))
    mockPost.mockResolvedValue({ success: true })

    render(
      <TooltipProvider>
        <PostgreSQLPage />
      </TooltipProvider>,
    )
    const create = await screen.findByRole('button', { name: 'Create export request range' })
    expect(create).toBeDisabled()
    fireEvent.change(screen.getByLabelText('From (UTC, inclusive)'), {
      target: { value: '2020-02-01' },
    })
    fireEvent.change(screen.getByLabelText('To (UTC, exclusive)'), {
      target: { value: '2020-02-02' },
    })
    fireEvent.click(create)
    expect(screen.getByText(/Split the export request and attempt ranges/)).toBeVisible()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    })
    expect(mockPost).toHaveBeenCalledWith('/api/v1/psql/jobs', {
      type: 'createPartitions',
      requestRange: { fromDate: '2020-02-01', toDate: '2020-02-02', maxDefaultRows: 5000 },
    })
  })
})
