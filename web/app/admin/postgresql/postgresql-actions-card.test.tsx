import { PartitionSummary } from './partition-summary'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { UiMessagesHydrator } from '@/lib/i18n/ui-messages-hydrator'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type {
  ClassifierPartitionRange,
  PartitionAction,
  PsqlAction,
  RequestPartitionRange,
} from './postgresql-state'
import { PostgreSQLActionsCard } from './postgresql-actions-card'
import { PsqlActionButton } from './postgresql-action-button'

describe('PostgreSQLActionsCard', () => {
  it('opens the matching confirmation action for each partition button', () => {
    const setPendingAction = vi.fn<(action: PartitionAction) => void>()

    render(
      <TooltipProvider>
        <PostgreSQLActionsCard
          partitions={null}
          actionLoading={{}}
          onAction={vi.fn<(action: PsqlAction) => void>()}
          setPendingAction={setPendingAction}
          setPendingClassifierAction={vi.fn<
            (action: PartitionAction, range: ClassifierPartitionRange) => void
          >()}
          setPendingRequestAction={vi.fn<
            (action: PartitionAction, range: RequestPartitionRange) => void
          >()}
        />
      </TooltipProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Create Partitions' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cleanup Partitions' }))

    expect(setPendingAction).toHaveBeenNthCalledWith(1, 'createPartitions')
    expect(setPendingAction).toHaveBeenNthCalledWith(2, 'cleanupPartitions')
    expect(setPendingAction).toHaveBeenCalledTimes(2)
  })

  it('requires an ordered date range and bounded row budget before confirming operator actions', () => {
    const setPendingClassifierAction =
      vi.fn<Parameters<typeof PostgreSQLActionsCard>[0]['setPendingClassifierAction']>()

    render(
      <TooltipProvider>
        <PostgreSQLActionsCard
          partitions={{
            tables: [
              {
                name: 'topic_classifier_results',
                split_operator: 'classifier',
                estimated_rows: 10,
                minimum_split_rows: 10,
                high_water_rows: 100,
                partition_count: 0,
                total_size_bytes: 0,
                partitions: [],
              },
            ],
          }}
          actionLoading={{}}
          onAction={vi.fn<Parameters<typeof PostgreSQLActionsCard>[0]['onAction']>()}
          setPendingAction={vi.fn<
            Parameters<typeof PostgreSQLActionsCard>[0]['setPendingAction']
          >()}
          setPendingClassifierAction={setPendingClassifierAction}
          setPendingRequestAction={vi.fn<
            Parameters<typeof PostgreSQLActionsCard>[0]['setPendingRequestAction']
          >()}
        />
      </TooltipProvider>,
    )

    const create = screen.getByRole('button', { name: 'Create classifier range' })
    const retire = screen.getByRole('button', { name: 'Retire classifier range' })
    expect(create).toBeDisabled()
    expect(retire).toBeDisabled()

    fireEvent.change(screen.getByLabelText('From (UTC, inclusive)'), {
      target: { value: '2020-02-02' },
    })
    fireEvent.change(screen.getByLabelText('To (UTC, exclusive)'), {
      target: { value: '2020-02-01' },
    })
    expect(create).toBeDisabled()

    fireEvent.change(screen.getByLabelText('From (UTC, inclusive)'), {
      target: { value: '2020-02-01' },
    })
    fireEvent.change(screen.getByLabelText('To (UTC, exclusive)'), {
      target: { value: '2020-02-02' },
    })
    fireEvent.change(screen.getByLabelText('Rows per DEFAULT (maximum 5,000)'), {
      target: { value: '5001' },
    })
    expect(create).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Rows per DEFAULT (maximum 5,000)'), {
      target: { value: '100' },
    })
    expect(create).toBeEnabled()
    expect(retire).toBeEnabled()

    fireEvent.click(create)
    expect(setPendingClassifierAction).toHaveBeenCalledWith('createPartitions', {
      fromDate: '2020-02-01',
      toDate: '2020-02-02',
      maxDefaultRows: 100,
    })
    fireEvent.click(retire)
    expect(setPendingClassifierAction).toHaveBeenCalledWith('cleanupPartitions', {
      fromDate: '2020-02-01',
      toDate: '2020-02-02',
    })
  })

  it('dispatches the selected database action and shows its pending state with a stable selector', () => {
    const onAction = vi.fn<(action: PsqlAction) => void>()
    const { rerender } = render(
      <PsqlActionButton
        action='runMigrations'
        label='Run Migrations'
        loading={false}
        onAction={onAction}
        dataPw='postgresql-run-migrations'
      />,
    )
    const action = screen.getByRole('button', { name: 'Run Migrations' })
    expect(action).toHaveAttribute('data-pw', 'postgresql-run-migrations')
    fireEvent.click(action)
    expect(onAction).toHaveBeenCalledExactlyOnceWith('runMigrations')

    rerender(
      <PsqlActionButton
        action='runMigrations'
        label='Run Migrations'
        loading
        onAction={onAction}
      />,
    )
    const pending = screen.getByRole('button', { name: 'Running...' })
    expect(pending).toBeDisabled()
    expect(pending).toHaveAttribute('data-pw', 'button')
    fireEvent.click(pending)
    expect(onAction).toHaveBeenCalledTimes(1)
  })
})

describe('PartitionSummary', () => {
  it('puts tables above high water first and explains blocked splits while monthly tables stay read-only', () => {
    const base = {
      minimum_split_rows: 10,
      high_water_rows: 100,
      partition_count: 0,
      total_size_bytes: 0,
      partitions: [],
    }
    render(
      <PartitionSummary
        disabled={false}
        creating={false}
        onFirstSplit={vi.fn<() => void>()}
        onSplit={vi.fn<() => void>()}
        tables={[
          { ...base, name: 'crawls', estimated_rows: 100, split_operator: null },
          {
            ...base,
            name: 'user_data_requests',
            estimated_rows: 9,
            split_operator: 'user-data-request',
          },
          {
            ...base,
            name: 'topic_classifier_results',
            estimated_rows: 101,
            split_operator: 'classifier',
          },
        ]}
      />,
    )
    const items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('topic_classifier_results')
    expect(screen.getByRole('button', { name: 'Create classifier range' })).toHaveClass(
      'bg-destructive',
    )
    expect(screen.getByRole('button', { name: 'Create export request range' })).toBeDisabled()
    expect(items[2]).toHaveTextContent('user_data_requests is below its minimum row count of 10.')
    expect(items[1]?.querySelector('button')).toBeNull()
  })

  it('renders the range controls and partition counts in French and preserves PostgreSQL identifiers', async () => {
    const catalog = await loadJsonMessages('fr')
    const bound = "FOR VALUES FROM ('2026-01-01') TO ('2026-02-01')"
    const thresholds = {
      minimum_split_rows: 5_000,
      high_water_rows: 10_000,
      total_size_bytes: 0,
    }
    render(
      <UiLocaleProvider uiLocale='fr'>
        <UiMessagesHydrator
          locale='fr'
          catalog={catalog}
        >
          <TooltipProvider>
            <PostgreSQLActionsCard
              partitions={{
                tables: [
                  {
                    ...thresholds,
                    name: 'crawls',
                    split_operator: null,
                    estimated_rows: 12_345,
                    partition_count: 1,
                    partitions: [
                      { name: 'crawls__202601', bound, size_bytes: 0, drop_refusal: null },
                    ],
                  },
                  {
                    ...thresholds,
                    name: 'user_data_requests',
                    split_operator: 'user-data-request',
                    estimated_rows: 999,
                    partition_count: 0,
                    partitions: [],
                  },
                ],
              }}
              actionLoading={{}}
              onAction={vi.fn<(action: PsqlAction) => void>()}
              setPendingAction={vi.fn<(action: PartitionAction) => void>()}
              setPendingClassifierAction={vi.fn<
                (action: PartitionAction, range: ClassifierPartitionRange) => void
              >()}
              setPendingRequestAction={vi.fn<
                (action: PartitionAction, range: RequestPartitionRange) => void
              >()}
            />
          </TooltipProvider>
        </UiMessagesHydrator>
      </UiLocaleProvider>,
    )

    const summary = within(screen.getByRole('region', { name: 'Taille des partitions' }))
    expect(
      summary.getByText('Lignes estimées : 12 345 · Minimum : 5 000 · Seuil haut : 10 000')
        .textContent,
    ).toBe('Lignes estimées : 12\u202f345 · Minimum : 5\u202f000 · Seuil haut : 10\u202f000')
    expect(summary.getByText('Au-dessus du seuil haut')).toBeInTheDocument()
    expect(
      summary.getByText('Aucun opérateur de scission de plage n’est disponible pour cette table.'),
    ).toBeInTheDocument()
    expect(
      summary.getByText('user_data_requests est sous son seuil minimal de 5 000 lignes.'),
    ).toBeInTheDocument()
    expect(summary.getByText(`crawls__202601 · ${bound}`)).toBeInTheDocument()
    expect(
      summary.getByRole('button', { name: 'Créer une plage de demandes d’exportation' }),
    ).toBeDisabled()
    expect(screen.getByLabelText('Du (UTC, inclus)')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Retirer une plage du classificateur' }),
    ).toBeDisabled()
  })
})
