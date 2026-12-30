import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { evalSetName, evalSetType } from '@/lib/i18n/code-labels/eval-set'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CaseTable } from './case-table'
import { History } from './history'
import { Personal } from './personal'
import { RunControls } from './run-controls'
import { SetIdentity } from './set-identity'
import { SetSettings } from './set-settings'
import type { Model } from './use-eval-workspace'

export function SetView({ model }: { model: Model }) {
  const t = useTranslations()
  const { workspace, suite, write, change, communityId } = model
  if (!suite) return null
  const type = evalSetType(suite)
  const name = evalSetName(suite, t)
  const handleViewChange = (view: string) => model.setView(view)
  return (
    <>
      <Button
        type='button'
        variant='ghost'
        onClick={() => model.setSelection(undefined)}
      >
        {t('evals.allSets')}
      </Button>
      <div className='space-y-1'>
        <h2
          ref={focusIfLost}
          tabIndex={-1}
          className='text-xl font-semibold wrap-anywhere'
        >
          {name}
        </h2>
        {type && <p className='max-w-prose'>{t(type.description)}</p>}
        <SetIdentity suite={suite} />
      </div>
      {/* Manual: a closing dialog returns focus to the Cases tab after a pilot has moved to Runs. */}
      <Tabs
        activationMode='manual'
        value={model.view}
        onValueChange={handleViewChange}
      >
        <TabsList>
          <TabsTrigger value='cases'>{t('evals.cases')}</TabsTrigger>
          <TabsTrigger value='runs'>{t('evals.runs')}</TabsTrigger>
          <TabsTrigger value='settings'>{t('evals.settings')}</TabsTrigger>
        </TabsList>
        <TabsContent value='settings'>
          <SetSettings
            suite={suite}
            name={name}
            write={write}
            change={change}
          />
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
        {/* Stays mounted so a half-written case survives a look at another tab. */}
        <TabsContent
          value='cases'
          forceMount
          className='data-[state=inactive]:hidden'
        >
          <CaseTable model={model} />
        </TabsContent>
      </Tabs>
    </>
  )
}
