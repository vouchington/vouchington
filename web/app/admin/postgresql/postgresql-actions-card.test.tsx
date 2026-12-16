import { PartitionSummary } from './partition-summary'
import { fireEvent, render, screen } from '@testing-library/react'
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
    expect(screen.getByRole('button', { name: 'Create Classifier Range' })).toHaveClass(
      'bg-destructive',
    )
    expect(screen.getByRole('button', { name: 'Create Export Request Range' })).toBeDisabled()
    expect(items[2]).toHaveTextContent('user_data_requests is below its minimum of 10 rows.')
    expect(items[1]?.querySelector('button')).toBeNull()
  })
})
