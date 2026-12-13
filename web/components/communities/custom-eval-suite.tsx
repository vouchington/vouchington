'use client'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'

export function CustomEvalSuite({
  busy,
  create,
}: {
  busy: boolean
  create: (rule: string, text: string, matches: boolean, form: HTMLFormElement) => void
}) {
  const t = useTranslations()
  return (
    <form
      className='space-y-2'
      onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const rule = data.get('rule')
        const sample = data.get('sample')
        if (typeof rule !== 'string' || typeof sample !== 'string') return
        const form = event.currentTarget
        create(rule, sample, data.has('matches'), form)
      }}
    >
      <Label>
        {t('extracted.communities.personalEvals.rule')}
        <Textarea
          name='rule'
          required
          maxLength={10000}
          disabled={busy}
        />
      </Label>
      <Label>
        {t('extracted.communities.personalEvals.sample')}
        <Textarea
          name='sample'
          required
          maxLength={10000}
          disabled={busy}
        />
      </Label>
      <Label className='flex items-center gap-2'>
        <Checkbox
          name='matches'
          disabled={busy}
        />
        {t('extracted.communities.personalEvals.matches')}
      </Label>
      <Button
        type='submit'
        disabled={busy}
      >
        {t('extracted.communities.personalEvals.create')}
      </Button>
    </form>
  )
}
