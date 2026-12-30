import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { evals } from '@/lib/api/client/evals'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Suite } from '@/types/evals'
import { Archive } from './display'

export function SetSettings({
  suite,
  name,
  write,
  change,
}: {
  suite: Suite
  name: string
  write: boolean
  change: (task: () => Promise<unknown>, message: string) => void
}) {
  const t = useTranslations()
  const hasFloor = suite.grader_kind === 'classifier' || suite.grader_kind === 'story_choice'
  return (
    <Card className='space-y-4 p-4'>
      {!write && hasFloor && (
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
          {hasFloor && (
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
            name={name}
            confirm={() => change(() => evals.archive(suite.id), t('evals.setArchived'))}
          />
        </form>
      )}
    </Card>
  )
}
