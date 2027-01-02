import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getFormText } from '@/lib/form-data'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ClassifierQuestions({ draft }: { draft: FormData | undefined }) {
  const t = useTranslations()
  const text = (name: string) => (draft ? (getFormText(draft, name) ?? undefined) : undefined)
  return (
    <>
      <fieldset
        aria-label={t('evals.firstQuestion')}
        className='grid min-w-0 gap-2 rounded-md border p-4'
      >
        <Label className='grid gap-1.5'>
          {t('evals.classifierQuestion')}
          <Input
            required
            name='rules'
            defaultValue={text('rules')}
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
      </fieldset>
      <fieldset
        aria-label={t('evals.secondQuestion')}
        className='grid min-w-0 gap-2 rounded-md border p-4'
      >
        <Label className='grid gap-1.5'>
          {t('evals.secondQuestionOptional')}
          <Input
            name='second'
            defaultValue={text('second')}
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
      </fieldset>
      <details>
        <summary className='cursor-pointer text-sm font-medium'>{t('evals.advanced')}</summary>
        <div className='grid gap-1.5 pt-2'>
          <Label className='grid gap-1.5'>
            {t('evals.candidateKeyOptional')}
            <Input
              name='key0'
              defaultValue={text('key0')}
              maxLength={128}
            />
          </Label>
          <p className='text-sm text-muted-foreground'>{t('evals.candidateKeyHelp')}</p>
        </div>
      </details>
    </>
  )
}
