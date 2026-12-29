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
        <Label className='grid gap-1'>
          {t('evals.publishedAt')}
          <Input
            name='publishedAt'
            defaultValue={field('publishedAt')}
          />
        </Label>
      )}
      {Array.from({ length: count }, (_, i) => (
        <fieldset
          key={i}
          className='grid gap-2'
        >
          {grader !== 'story_post' && (
            <Label>
              {t('evals.candidateKey')}
              <Input
                name={`key${i}`}
                required
                maxLength={128}
                defaultValue={field(`key${i}`)}
              />
            </Label>
          )}
          <Label>
            {t('evals.candidateTitle')}
            <Input
              name={`title${i}`}
              required
              maxLength={500}
              defaultValue={field(`title${i}`)}
            />
          </Label>
          {grader !== 'topics' && (
            <Label>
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
      <Button
        type='button'
        disabled={count >= (grader === 'story_post' ? 50 : 100)}
        onClick={() => setCount(count + 1)}
      >
        {t('evals.addCandidate')}
      </Button>
      {count > 1 && (
        <Button
          type='button'
          onClick={() => setCount(count - 1)}
        >
          {t('evals.removeCandidate')}
        </Button>
      )}
    </>
  )
}
