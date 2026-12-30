'use client'
import { useState, type ReactNode } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Card } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Sets } from './sets'
import { SetView } from './set-view'
import type { Workspace } from '@/types/evals'
import { useEvalWorkspace } from './use-eval-workspace'

type Props = { initial: Workspace; communityId?: string; calibration?: ReactNode }

export function EvalWorkspace({ initial, communityId, calibration }: Props) {
  const t = useTranslations()
  const model = useEvalWorkspace({ initial, communityId })
  const [section, setSection] = useState('sets')
  const { workspace, suite, write } = model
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
  const sets = (
    <fieldset
      disabled={model.pending}
      className='min-w-0 space-y-4'
    >
      <output className='sr-only'>{model.pending ? t('evals.working') : ''}</output>
      {!write && <p>{t('evals.thisAccountHasReadOnlyAccess')}</p>}
      {suite ? <SetView model={model} /> : <Sets model={model} />}
    </fieldset>
  )
  // An open set fills the page: calibration belongs beside the list of sets, not inside one.
  if (!calibration || suite) return sets
  return (
    <Tabs
      value={section}
      onValueChange={setSection}
    >
      <TabsList className='h-auto flex-wrap justify-start'>
        <TabsTrigger value='sets'>{t('evals.evaluationSets')}</TabsTrigger>
        <TabsTrigger value='calibration'>{t('evals.embedding')}</TabsTrigger>
      </TabsList>
      <TabsContent value='sets'>{sets}</TabsContent>
      <TabsContent value='calibration'>{calibration}</TabsContent>
    </Tabs>
  )
}
