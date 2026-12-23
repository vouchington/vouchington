import { formatNumber } from '@ts-shared/utils/format'
import { Button } from '@/components/ui/button'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PartitionStatusResponseBody } from '@/types/api-responses'

type Table = PartitionStatusResponseBody['tables'][number]

function aboveHighWater(table: Table) {
  return table.estimated_rows > table.high_water_rows
}

export function PartitionSummary({
  tables,
  disabled,
  onSplit,
  onFirstSplit,
  creating,
}: {
  tables: Table[]
  disabled: boolean
  creating: boolean
  onFirstSplit: (family: NonNullable<Table['split_operator']>) => void
  onSplit: (operator: NonNullable<Table['split_operator']>) => void
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const heading = t('extracted.postgresql.partitionSizes')
  const sorted = tables.toSorted(
    (a, b) =>
      Number(aboveHighWater(b)) - Number(aboveHighWater(a)) ||
      b.estimated_rows - a.estimated_rows ||
      a.name.localeCompare(b.name),
  )
  return (
    <section aria-label={heading}>
      <h2 className='font-semibold'>{heading}</h2>
      <p className='text-sm'>{t('extracted.postgresql.splitRequirements')}</p>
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
                    {table.name} ({formatNumber(table.partition_count, locale)})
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
                  {t('extracted.postgresql.rowThresholds', {
                    estimated: formatNumber(table.estimated_rows, locale),
                    minimum: formatNumber(table.minimum_split_rows, locale),
                    highWater: formatNumber(table.high_water_rows, locale),
                  })}
                </p>
                {table.split_refusal === 'validate_timeout' && (
                  <p className='text-destructive'>
                    {t('extracted.postgresql.splitValidationTimeout')}
                  </p>
                )}
                {aboveHighWater(table) && (
                  <p className='text-destructive'>{t('extracted.postgresql.aboveHighWater')}</p>
                )}
                {blocker && (
                  <p className='wrap-anywhere'>
                    {t('extracted.postgresql.belowMinimum', {
                      table: blocker.name,
                      minimum: formatNumber(blocker.minimum_split_rows, locale),
                    })}
                  </p>
                )}
                {operator === null && <p>{t('extracted.postgresql.noSplitOperator')}</p>}
              </div>
              {operator &&
                table.partitions.length === 1 &&
                table.partitions[0]?.bound === 'DEFAULT' && (
                  <Button
                    variant='outline'
                    disabled={creating || Boolean(blocker) || Boolean(table.split_refusal)}
                    onClick={() => onFirstSplit(operator)}
                  >
                    {t('extracted.postgresql.splitFutureWrites')}
                  </Button>
                )}
              {operator && (
                <Button
                  variant={aboveHighWater(table) ? 'destructive' : 'outline'}
                  disabled={disabled || Boolean(blocker) || Boolean(table.first_split_pending)}
                  onClick={() => onSplit(operator)}
                >
                  {operator === 'classifier'
                    ? t('extracted.postgresql.createClassifierRange')
                    : t('extracted.postgresql.createExportRange')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
