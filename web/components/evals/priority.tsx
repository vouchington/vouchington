import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { getFormText } from '@/lib/form-data'
import { codeLabel } from '@/lib/i18n/code-label'
import { EVAL_PRIORITY_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Example } from '@/types/evals'

export function Priority({ example, draft }: { example?: Example; draft?: FormData }) {
  const t = useTranslations()
  return (
    <>
      <Label className='grid gap-1.5'>
        {t('evals.priority')}{' '}
        <NativeSelect
          key={example?.priority}
          name='priority'
          defaultValue={example?.priority ?? (draft && getFormText(draft, 'priority')) ?? 'medium'}
        >
          {(['critical', 'high', 'medium', 'low'] as const).map(priority => (
            <option
              key={priority}
              value={priority}
            >
              {codeLabel(EVAL_PRIORITY_LABEL_KEYS, priority, t)}
            </option>
          ))}
        </NativeSelect>
      </Label>
      <Label className='flex h-8 items-center gap-2'>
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
