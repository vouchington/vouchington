import { NativeSelect } from '@/components/ui/select'
import { getFormText } from '@/lib/form-data'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import type { Suite } from '@/types/evals'

export function CustomCandidates({
  grader,
  draft,
  count,
  setCount,
}: {
  grader: Suite['grader_kind']
  draft: FormData | undefined
  count: number
  setCount: (value: number) => void
}) {
  const t = useTranslations()
  const field = (name: string) => (draft ? (getFormText(draft, name) ?? undefined) : undefined)
  return (
    <>
      {grader === 'story_post' && (
        <Label className='grid gap-1.5'>
          {t('evals.publishedAt')}
          <Input
            name='publishedAt'
            defaultValue={field('publishedAt')}
          />
        </Label>
      )}
      <p className='text-sm text-muted-foreground'>
        {grader === 'story_post' ? t('evals.articlesHelp') : t('evals.candidatesHelp')}
      </p>
      {Array.from({ length: count }, (_, i) => (
        <fieldset
          key={i}
          aria-label={t('evals.candidateNumber', { number: i + 1 })}
          className='grid min-w-0 gap-3 rounded-md border p-3'
        >
          <p className='text-sm font-semibold'>{t('evals.candidateNumber', { number: i + 1 })}</p>
          {grader !== 'story_post' && (
            <Label className='grid gap-1.5'>
              {t('evals.candidateKey')}
              <Input
                name={`key${i}`}
                required
                maxLength={128}
                defaultValue={field(`key${i}`)}
              />
            </Label>
          )}
          <Label className='grid gap-1.5'>
            {grader === 'topics' ? t('evals.topicName') : t('evals.candidateTitle')}
            <Input
              name={`title${i}`}
              required
              maxLength={500}
              defaultValue={field(`title${i}`)}
            />
          </Label>
          {grader !== 'topics' && (
            <Label className='grid gap-1.5'>
              {t('evals.candidateText')}
              <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- AddCase guards the candidate fields even while closed
                name={`body${i}`}
                required
                maxLength={10000}
                defaultValue={field(`body${i}`)}
              />
            </Label>
          )}
        </fieldset>
      ))}
      <div className='flex flex-wrap gap-2'>
        <Button
          variant='outline'
          type='button'
          disabled={count >= (grader === 'story_post' ? 50 : 100)}
          onClick={() => setCount(count + 1)}
        >
          {t('evals.addCandidate')}
        </Button>
        {count > 1 && (
          <Button
            variant='ghost'
            type='button'
            onClick={() => setCount(count - 1)}
          >
            {t('evals.removeCandidate')}
          </Button>
        )}
      </div>
    </>
  )
}

export function StoryPicker({
  rows,
  selected,
}: {
  rows: { field: string; key: string; title: string | undefined }[]
  selected: string
}) {
  const t = useTranslations()
  return (
    <>
      <Input
        type='hidden'
        name='expected'
        value={selected === 'none' ? 'none' : (rows.find(row => row.field === selected)?.key ?? '')}
      />
      <Label className='grid min-w-0 gap-1.5'>
        {t('evals.expectedChoice')}
        <NativeSelect
          name='storyRow'
          required
          defaultValue={selected}
          className='min-w-0 w-full'
        >
          <option value=''>{t('evals.chooseStory')}</option>
          <option value='none'>{t('evals.noMatch')}</option>
          {rows.map(({ field, key, title }, i) => {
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
  )
}
