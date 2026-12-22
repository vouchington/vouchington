import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { evals } from '@/lib/api/client/evals'
import type { Model } from './use-eval-workspace'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { Stamp, Status } from './display'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Personal } from './personal'
import { getFormText } from '@/lib/form-data'
export function Sets({ model }: { model: Model }) {
  const t = useTranslations()
  const locale = useUiLocale()
  const { workspace, communityId, write, perform, reload, cursor, open } = model
  return (
    <>
      <Card className='overflow-hidden'>
        <div className='flex flex-wrap items-center justify-between gap-3 p-4'>
          <h2 className='text-lg font-semibold'>{t('evals.evaluationSets')}</h2>
          {write && workspace.slot ? (
            <form
              className='flex flex-wrap items-end gap-3'
              action={data =>
                perform(async () => {
                  const created = await evals.create(
                    getFormText(data, 'classifier')?.trim() ?? 'community-moderation',
                    communityId,
                  )
                  await reload(created.id)
                }, t('evals.setCreated'))
              }
            >
              {!communityId && (
                <Label className='grid gap-1.5'>
                  {t('evals.classifierSlug')}{' '}
                  <Input
                    name='classifier'
                    required
                  />
                </Label>
              )}
              <Button type='submit'>{t('evals.createSet')}</Button>
            </form>
          ) : null}
        </div>
        {workspace.results.length > 0 && (
          <Table scrollLabel={t('evals.evaluationSets')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('evals.classifier')}</TableHead>
                <TableHead>{t('evals.cases')}</TableHead>
                <TableHead>{t('evals.activeModel')}</TableHead>
                <TableHead>{t('evals.lastRun')}</TableHead>
                <TableHead>{t('evals.precisionFloor')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {workspace.results.map(row => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Button
                      type='button'
                      variant='link'
                      className='h-auto p-0 text-foreground'
                      onClick={() => perform(() => open(row))}
                    >
                      {row.classifier}
                    </Button>
                    <div className='text-xs text-muted-foreground'>
                      <Stamp value={row.created_at} />
                    </div>
                  </TableCell>
                  <TableCell>{row.case_count}</TableCell>
                  <TableCell>
                    {row.active_model ?? '—'}
                    {row.active_prompt_created_at && (
                      <div>
                        <Stamp value={row.active_prompt_created_at} />
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {row.last_status ? <Status value={row.last_status} /> : '—'}
                  </TableCell>
                  <TableCell>
                    {row.grader_kind === 'classifier'
                      ? row.precision_floor.toLocaleString(locale, {
                          style: 'percent',
                          maximumFractionDigits: 2,
                        })
                      : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <div className='flex justify-center gap-2 empty:hidden p-4 text-muted-foreground'>
          {!workspace.results.length && <p>{t('evals.noEvaluationSetsYet')}</p>}
          {cursor && (
            <Button
              variant='outline'
              type='button'
              onClick={() => perform(() => reload())}
            >
              {t('evals.newestSets')}
            </Button>
          )}
          {workspace.page_info.end_cursor && (
            <Button
              variant='outline'
              type='button'
              onClick={() =>
                perform(() => reload(undefined, workspace.page_info.end_cursor ?? undefined))
              }
            >
              {t('evals.olderSets')}
            </Button>
          )}
        </div>
      </Card>
      {communityId && <Personal model={model} />}
    </>
  )
}
