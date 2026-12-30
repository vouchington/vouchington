import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { CustomCandidates } from './custom-candidates'
import { ClassifierQuestions } from './classifier-questions'
import { CaseSource } from './case-source'
import { defaultSourceKind } from './default-source-kind'
import { Priority } from './priority'
import { getFormText } from '@/lib/form-data'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState } from 'react'
import {
  Dialog,
  DialogTitle,
  DialogTrigger,
  DialogContent,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Suite } from '@/types/evals'
function draftText(draft: FormData | undefined, name: string) {
  return draft ? (getFormText(draft, name) ?? undefined) : undefined
}
export function AddCase({
  grader,
  add,
  pilot,
  pending,
}: {
  grader: Suite['grader_kind']
  pending: boolean
  add: (form: HTMLFormElement, close: () => void) => void
  pilot: boolean
}) {
  const t = useTranslations()
  const [draft, setDraft] = useState<FormData>()
  const kind = draftText(draft, 'kind') ?? defaultSourceKind(grader)
  const [count, setCount] = useState(1)
  const [open, setOpen] = useState(false)
  const fields = ['source', 'expected', 'rules', 'second', 'publishedAt']
  for (let i = 0; i < count; i++) fields.push(`title${i}`, `body${i}`, `key${i}`)
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <UnsavedChangesGuard dirty={fields.some(name => Boolean(draftText(draft, name)))} />
      <DialogTrigger asChild>
        <Button type='button'>{t('evals.addCase')}</Button>
      </DialogTrigger>
      <DialogContent className='max-h-[90dvh] overflow-y-auto'>
        <DialogTitle>{t('evals.newCase')}</DialogTitle>
        <DialogDescription>{t('evals.chooseASourceAndDescribeTheExpected')}</DialogDescription>
        <fieldset
          disabled={pending}
          className='min-w-0'
        >
          <form
            className='grid gap-4'
            onChange={event => setDraft(new FormData(event.currentTarget))}
            onSubmit={event => {
              event.preventDefault()
              add(event.currentTarget, () => {
                setCount(1)
                setDraft(undefined)
                setOpen(false)
              })
            }}
          >
            <CaseSource
              grader={grader}
              kind={kind}
              source={draftText(draft, 'source')}
            />
            {grader === 'story_post' && (
              <p className='text-sm text-muted-foreground'>{t('evals.rubric')}</p>
            )}
            {(grader === 'story_choice' || grader === 'topics') && (
              <Label className='grid gap-1.5'>
                {grader === 'topics' ? t('evals.expectedTopics') : t('evals.expectedStory')}
                <Input
                  name='expected'
                  required={kind === 'custom' && grader === 'story_choice'}
                  defaultValue={draftText(draft, 'expected')}
                />
              </Label>
            )}
            {kind === 'custom' && grader !== 'classifier' && (
              <CustomCandidates
                grader={grader}
                draft={draft}
                count={count}
                setCount={setCount}
              />
            )}
            {grader === 'classifier' && <ClassifierQuestions draft={draft} />}
            <div className='flex flex-wrap items-end gap-4 border-t pt-4'>
              <Priority draft={draft} />
              <Button
                type='submit'
                className='ml-auto'
              >
                {pilot ? t('evals.addCaseAndRunPilot') : t('evals.addCase')}
              </Button>
            </div>
          </form>
        </fieldset>
      </DialogContent>
    </Dialog>
  )
}
