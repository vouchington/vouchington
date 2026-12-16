import { Button } from '@/components/ui/button'
import type { PartitionStatusResponseBody } from '@/types/api-responses'

type Table = PartitionStatusResponseBody['tables'][number]

function aboveHighWater(table: Table) {
  return table.estimated_rows > table.high_water_rows
}

const rows = new Intl.NumberFormat('en-US')

export function PartitionSummary({
  tables,
  disabled,
  onSplit,
}: {
  tables: Table[]
  disabled: boolean
  onSplit: (operator: NonNullable<Table['split_operator']>) => void
}) {
  const sorted = tables.toSorted(
    (a, b) =>
      Number(aboveHighWater(b)) - Number(aboveHighWater(a)) ||
      b.estimated_rows - a.estimated_rows ||
      a.name.localeCompare(b.name),
  )
  return (
    <section aria-label='Partition sizes'>
      <h3 className='font-semibold'>Partition sizes</h3>
      <p className='text-sm'>
        Splits use the UTC range above. Every table in the same group must meet its minimum.
      </p>
      <ul className='divide-y'>
        {sorted.map(table => {
          const operator = table.split_operator
          const blocker =
            operator &&
            tables.find(
              peer =>
                peer.split_operator === operator && peer.estimated_rows < peer.minimum_split_rows,
            )
          return (
            <li
              key={table.name}
              className='flex flex-wrap items-center justify-between gap-2 py-3 text-sm'
            >
              <div className='min-w-0'>
                <details>
                  <summary className='cursor-pointer wrap-anywhere font-medium'>
                    {table.name} ({table.partition_count})
                  </summary>
                  {table.partitions.map(child => (
                    <p
                      key={child.name}
                      className='wrap-anywhere font-mono text-xs'
                    >
                      {child.name} · {child.bound}
                    </p>
                  ))}
                </details>
                <p>
                  Estimated rows {rows.format(table.estimated_rows)} · Minimum{' '}
                  {rows.format(table.minimum_split_rows)} · High water{' '}
                  {rows.format(table.high_water_rows)}
                </p>
                {aboveHighWater(table) && <p className='text-destructive'>Above high water</p>}
                {blocker && (
                  <p className='wrap-anywhere'>
                    {blocker.name} is below its minimum of {rows.format(blocker.minimum_split_rows)}{' '}
                    rows.
                  </p>
                )}
              </div>
              {operator && (
                <Button
                  variant={aboveHighWater(table) ? 'destructive' : 'outline'}
                  disabled={disabled || Boolean(blocker)}
                  onClick={() => onSplit(operator)}
                >
                  {operator === 'classifier'
                    ? 'Create Classifier Range'
                    : 'Create Export Request Range'}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
