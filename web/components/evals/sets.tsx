import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { ListContinuation } from '@/components/shared/list-continuation'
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
import { useState } from 'react'
import { NativeSelect } from '@/components/ui/select'
import type { Suite } from '@/types/evals'
export function Sets({ model }: { model: Model }) {
  const t = useTranslations()
  const [grader, setGrader] = useState<Suite['grader_kind']>('classifier')
  const locale = useUiLocale()
  const { workspace, communityId, write, perform, reload, cursor, open } = model
  return (
    <>
      <Card className='overflow-hidden'>
        <div className='flex flex-wrap items-center justify-between gap-3 p-4'>
          <h2 className='text-lg font-semibold'>{t('evals.evaluationSets')}</h2>
          {write && workspace.slot ? (
            <div className='flex flex-wrap items-end gap-3'>
              {/* Outside the form: a form reset would return the picker to its first value. */}
              {!communityId && (
                <Label className='grid gap-1.5'>
                  {t('evals.setType')}
                  <NativeSelect
                    value={grader}
                    onChange={event => setGrader(event.target.value as Suite['grader_kind'])}
                  >
                    <option value='classifier'>{t('evals.classifier')}</option>
                    <option value='story_choice'>{t('evals.storyClustering')}</option>
                    <option value='story_post'>{t('evals.storyPost')}</option>
                    <option value='topics'>{t('evals.autotaggerTopics')}</option>
                  </NativeSelect>
                </Label>
              )}
              <form
                className='flex flex-wrap items-end gap-3'
                // Not `action=`: React resets an action form even when the create fails.
                onSubmit={event => {
                  event.preventDefault()
                  const form = event.currentTarget
                  const data = new FormData(form)
                  perform(async () => {
                    const created = await evals.create(
                      communityId
                        ? { classifier: 'community-moderation', communityId }
                        : grader === 'classifier'
                          ? { classifier: getFormText(data, 'classifier')?.trim() ?? '' }
                          : { graderKind: grader },
                    )
                    form.reset()
                    await reload(created.id)
                  }, t('evals.setCreated'))
                }}
              >
                {!communityId && grader === 'classifier' && (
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
            </div>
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
                  <TableCell>
                    {row.case_count}
                    {row.skipped_case_count > 0 && (
                      <div className='text-xs text-muted-foreground'>
                        {t('evals.casesNotRunning', { count: row.skipped_case_count })}
                      </div>
                    )}
                  </TableCell>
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
                    {row.grader_kind === 'classifier' || row.grader_kind === 'story_choice'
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
          <ListContinuation
            isShown={Boolean(cursor)}
            endLabel={t('evals.newestSets')}
          >
            <Button
              variant='outline'
              type='button'
              onClick={() => perform(() => reload())}
            >
              {t('evals.newestSets')}
            </Button>
          </ListContinuation>
          <ListContinuation isShown={Boolean(workspace.page_info.end_cursor)}>
            <Button
              variant='outline'
              type='button'
              onClick={() =>
                perform(() => reload(undefined, workspace.page_info.end_cursor ?? undefined))
              }
            >
              {t('evals.olderSets')}
            </Button>
          </ListContinuation>
        </div>
      </Card>
      {communityId && <Personal model={model} />}
    </>
  )
}
