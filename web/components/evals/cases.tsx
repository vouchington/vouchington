import { CustomCandidates } from './custom-candidates'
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
import { Textarea } from '@/components/ui/textarea'
import { NativeSelect } from '@/components/ui/select'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Example, Suite } from '@/types/evals'
function draftText(draft: FormData | undefined, name: string) {
  return draft ? (getFormText(draft, name) ?? undefined) : undefined
}
export function Priority({ example, draft }: { example?: Example; draft?: FormData }) {
  const t = useTranslations()
  return (
    <>
      <Label className='grid gap-1.5'>
        {t('evals.priority')}{' '}
        <NativeSelect
          key={example?.priority}
          name='priority'
          defaultValue={example?.priority ?? draftText(draft, 'priority') ?? 'medium'}
        >
          {['critical', 'high', 'medium', 'low'].map(p => (
            <option key={p}>{p}</option>
          ))}
        </NativeSelect>
      </Label>
      <Label className='flex items-center gap-2'>
        <Input
          className='size-4'
          name='required'
          type='checkbox'
          defaultChecked={example?.required ?? draft?.has('required')}
        />{' '}
        {t('evals.required')}
      </Label>
    </>
  )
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
  const custom = draftText(draft, 'kind') === 'custom'
  const [count, setCount] = useState(1)
  const [open, setOpen] = useState(false)
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button type='button'>{t('evals.addCase')}</Button>
      </DialogTrigger>
      <DialogContent className='max-h-[90dvh] overflow-y-auto'>
        <DialogTitle>{t('evals.newCase')}</DialogTitle>
        <DialogDescription>{t('evals.chooseASourceAndDescribeTheExpected')}</DialogDescription>
        <fieldset disabled={pending}>
          <form
            className='grid gap-3'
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
            <Label className='grid gap-1'>
              {t('evals.source')}{' '}
              <NativeSelect
                name='kind'
                defaultValue={draftText(draft, 'kind')}
              >
                {grader === 'story_post' && <option value='story'>{t('evals.storyId')}</option>}
                {grader !== 'story_choice' && <option value='post'>{t('evals.postId')}</option>}
                {grader !== 'story_post' && <option value='rss'>{t('evals.feedItemId')}</option>}
                <option value='custom'>{t('evals.customText')}</option>
              </NativeSelect>
            </Label>
            <Label className='grid gap-1'>
              {custom && grader === 'story_post'
                ? t('evals.storyTitle')
                : t('evals.sourceIdOrText')}
              <Textarea
                className='block w-full'
                name='source'
                defaultValue={draftText(draft, 'source')}
                required
                maxLength={custom && grader === 'story_post' ? 500 : 10000}
              />
            </Label>
            {grader === 'story_post' && <p>{t('evals.rubric')}</p>}
            {(grader === 'story_choice' || grader === 'topics') && (
              <Label className='grid gap-1'>
                {grader === 'topics' ? t('evals.expectedTopics') : t('evals.expectedStory')}
                <Input
                  name='expected'
                  required={custom && grader === 'story_choice'}
                  defaultValue={draftText(draft, 'expected')}
                />
              </Label>
            )}
            {custom && grader !== 'classifier' && (
              <CustomCandidates
                grader={grader}
                draft={draft}
                count={count}
                setCount={setCount}
              />
            )}
            {grader === 'classifier' && (
              <>
                <Label className='grid gap-1.5'>
                  {t('evals.candidateKeyOptional')}
                  <Input
                    className='block w-full'
                    name='key0'
                    defaultValue={draftText(draft, 'key0')}
                    maxLength={128}
                  />
                </Label>
                <Label className='grid gap-1.5'>
                  {t('evals.classifierQuestion')}
                  <Input
                    className='block w-full'
                    required
                    name='rules'
                    defaultValue={draftText(draft, 'rules')}
                    maxLength={10000}
                  />
                </Label>
                <Label className='flex items-center gap-2'>
                  <Input
                    className='size-4'
                    type='checkbox'
                    name='match0'
                    defaultChecked={draft?.has('match0')}
                  />{' '}
                  {t('evals.expectedMatch')}
                </Label>
                <Label className='grid gap-1.5'>
                  {t('evals.secondQuestionOptional')}
                  <Input
                    name='second'
                    defaultValue={draftText(draft, 'second')}
                    className='block w-full'
                    maxLength={10000}
                  />
                </Label>
                <Label className='flex items-center gap-2'>
                  <Input
                    className='size-4'
                    type='checkbox'
                    name='match1'
                    defaultChecked={draft?.has('match1')}
                  />{' '}
                  {t('evals.expectedSecondMatch')}
                </Label>
              </>
            )}
            <div className='flex flex-wrap items-center gap-3'>
              <Priority draft={draft} />
              <Button type='submit'>
                {pilot ? t('evals.addCaseAndRunPilot') : t('evals.addCase')}
              </Button>
            </div>
          </form>
        </fieldset>
      </DialogContent>
    </Dialog>
  )
}
