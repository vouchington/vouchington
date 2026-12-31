import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { CustomCandidates } from './custom-candidates'
import { ClassifierQuestions } from './classifier-questions'
import { CaseSource } from './case-source'
import { defaultSourceKind } from './default-source-kind'
import { Priority } from './priority'
import { getFormText } from '@/lib/form-data'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useState, useId } from 'react'
import {
  Dialog,
  DialogTitle,
  DialogTrigger,
  DialogContent,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/select'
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
  const helpId = useId()
  const customStory = grader === 'story_choice' && kind === 'custom'
  const expected = draftText(draft, 'expected') ?? ''
  // Candidates can only be appended or removed from the end, so the field name
  // identifies the same row even while its key is blank or duplicates another.
  const storyRow = draftText(draft, 'storyRow') ?? ''
  const storyRows = customStory ? Array.from({ length: count }, (_, i) => `key${i}`) : []
  const storyKeys = storyRows.map(field => draftText(draft, field)?.trim() ?? '')
  const invalidKeys =
    customStory &&
    (storyKeys.includes('none') ||
      new Set(storyKeys).size !== storyKeys.length ||
      storyKeys.includes(''))
  const fields = ['source', 'expected', 'storyRow', 'rules', 'second', 'publishedAt']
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
            onChange={event => {
              const next = new FormData(event.currentTarget)
              if (customStory || (grader === 'story_choice' && draftText(next, 'kind') !== kind))
                next.delete('expected')
              if (grader === 'story_choice' && draftText(next, 'kind') !== kind) {
                next.delete('storyRow')
              }
              setDraft(next)
            }}
            onSubmit={event => {
              event.preventDefault()
              if (invalidKeys) return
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
            {customStory ? (
              <>
                <Input
                  type='hidden'
                  name='expected'
                  value={storyRow === 'none' ? 'none' : (draftText(draft, storyRow)?.trim() ?? '')}
                />
                <Label className='grid min-w-0 gap-1.5'>
                  {t('evals.expectedChoice')}
                  <NativeSelect
                    name='storyRow'
                    required
                    defaultValue={storyRow}
                    className='min-w-0 w-full'
                  >
                    <option value=''>{t('evals.chooseStory')}</option>
                    <option value='none'>{t('evals.noMatch')}</option>
                    {storyRows.map((field, i) => {
                      const key = storyKeys[i]
                      const title = draftText(draft, `title${i}`)?.trim()
                      return (
                        <option
                          key={field}
                          value={field}
                        >
                          {title && key
                            ? `${title} (${key})`
                            : title || key || t('evals.candidateNumber', { number: i + 1 })}
                        </option>
                      )
                    })}
                  </NativeSelect>
                </Label>
              </>
            ) : (
              (grader === 'story_choice' || grader === 'topics') && (
                <div className='grid gap-1.5'>
                  <Label className='grid gap-1.5'>
                    {grader === 'topics' ? t('evals.expectedTopics') : t('evals.expectedStory')}
                    <Input
                      name='expected'
                      aria-describedby={helpId}
                      defaultValue={expected}
                    />
                  </Label>
                  <p
                    id={helpId}
                    className='text-sm text-muted-foreground'
                  >
                    {grader === 'topics'
                      ? t('evals.expectedTopicsHelp')
                      : t('evals.expectedStoryHelp')}
                  </p>
                </div>
              )
            )}
            {kind === 'custom' && grader !== 'classifier' && (
              <CustomCandidates
                grader={grader}
                draft={draft}
                count={count}
                setCount={size => {
                  if (size < count && draft) {
                    const next = new FormData()
                    for (const [name, value] of draft) {
                      if (![`key${size}`, `title${size}`, `body${size}`].includes(name))
                        next.append(name, value)
                    }
                    if (storyRow === `key${size}`) next.delete('storyRow')
                    setDraft(next)
                  }
                  setCount(size)
                }}
              />
            )}
            {grader === 'classifier' && <ClassifierQuestions draft={draft} />}
            {invalidKeys && (
              <p className='text-sm text-muted-foreground'>{t('evals.storyKeyHelp')}</p>
            )}
            <div className='flex flex-wrap items-end gap-4 border-t pt-4'>
              <Priority draft={draft} />
              <Button
                type='submit'
                disabled={invalidKeys}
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
