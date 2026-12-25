'use client'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Sets } from './sets'
import { Archive, Stamp } from './display'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Personal } from './personal'
import { evals } from '@/lib/api/client/evals'
import type { Workspace } from '@/types/evals'
import { useEvalWorkspace } from './use-eval-workspace'
import { History } from './history'
import { CaseTable } from './case-table'
import { RunControls } from './run-controls'
type Props = { initial: Workspace; communityId?: string }
export function EvalWorkspace({ initial, communityId }: Props) {
  const t = useTranslations()
  const model = useEvalWorkspace({ initial, communityId })
  const { workspace, selection, suite, write, change } = model
  if (!workspace.enabled) {
    return (
      <Card className='p-4'>
        <h2 className='text-lg font-semibold'>{t('evals.evaluationSets')}</h2>
        <p className='text-muted-foreground'>
          {communityId ? t('evals.moderatorOff') : t('evals.globalOff')}
        </p>
      </Card>
    )
  }
  return (
    <fieldset
      disabled={model.pending}
      className='min-w-0 space-y-4'
    >
      <output className='sr-only'>{model.pending ? t('evals.working') : ''}</output>
      {!write && <p>{t('evals.thisAccountHasReadOnlyAccess')}</p>}
      {!suite && <Sets model={model} />}
      {suite && selection && (
        <>
          <Button
            type='button'
            variant='ghost'
            onClick={() => model.setSelection(undefined)}
          >
            {t('evals.allSets')}
          </Button>
          <div className='flex flex-wrap items-baseline gap-3'>
            <h2 className='text-xl font-semibold'>{suite.classifier}</h2>
            <Stamp value={suite.created_at} />
          </div>
          <Tabs
            defaultValue='cases'
            key={suite.id}
          >
            <TabsList>
              <TabsTrigger value='cases'>{t('evals.cases')}</TabsTrigger>
              <TabsTrigger value='runs'>{t('evals.runs')}</TabsTrigger>
              <TabsTrigger value='settings'>{t('evals.settings')}</TabsTrigger>
            </TabsList>
            <TabsContent value='settings'>
              <Card className='space-y-4 p-4'>
                {!write &&
                  (suite.grader_kind === 'classifier' || suite.grader_kind === 'story_choice') && (
                    <p>
                      {t('evals.minimumPrecision')} · {suite.precision_floor}
                    </p>
                  )}
                {write && (
                  <form
                    className='flex flex-wrap items-end gap-2'
                    key={`${suite.id}-${suite.precision_floor}`}
                    // Not `action=`: React resets an action form even when the save fails.
                    // A saved value remounts the form through its key.
                    onSubmit={event => {
                      event.preventDefault()
                      const data = new FormData(event.currentTarget)
                      change(
                        () => evals.floor(suite.id, Number(data.get('floor'))),
                        t('evals.precisionUpdated'),
                      )
                    }}
                  >
                    {(suite.grader_kind === 'classifier' ||
                      suite.grader_kind === 'story_choice') && (
                      <>
                        <Label className='grid gap-1.5'>
                          {t('evals.minimumPrecision')}{' '}
                          <Input
                            name='floor'
                            type='number'
                            min='0'
                            max='1'
                            step='0.0001'
                            defaultValue={suite.precision_floor}
                            required
                          />
                        </Label>
                        <Button type='submit'>{t('evals.saveMinimum')}</Button>
                      </>
                    )}
                    <Archive
                      label={t('evals.archiveSet')}
                      name={suite.classifier}
                      confirm={() => change(() => evals.archive(suite.id), t('evals.setArchived'))}
                    />
                  </form>
                )}
              </Card>
            </TabsContent>
            <TabsContent
              value='runs'
              className='space-y-4'
            >
              {write && (
                <Card className='space-y-4 p-4'>
                  <RunControls
                    workspace={workspace}
                    suite={suite}
                    community={!!communityId}
                    prompt={model.promptId}
                    platformEligible={model.platformEligible}
                    model={model}
                    change={change}
                  />
                  {communityId && <Personal model={model} />}
                </Card>
              )}
              <History model={model} />
            </TabsContent>
            <TabsContent
              value='cases'
              forceMount
              className='data-[state=inactive]:hidden'
            >
              <CaseTable model={model} />
            </TabsContent>
          </Tabs>
        </>
      )}
    </fieldset>
  )
}
