import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Suite } from '@/types/evals'

/** Where the case comes from, with the field named for that choice. */
export function CaseSource({
  grader,
  kind,
  source,
}: {
  grader: Suite['grader_kind']
  kind: string
  source: string | undefined
}) {
  const t = useTranslations()
  const custom = kind === 'custom'
  return (
    <>
      <Label className='grid gap-1.5'>
        {t('evals.source')}{' '}
        <NativeSelect
          name='kind'
          defaultValue={kind}
        >
          {grader === 'story_post' && <option value='story'>{t('evals.existingStory')}</option>}
          {grader !== 'story_choice' && <option value='post'>{t('evals.existingPost')}</option>}
          {grader !== 'story_post' && <option value='rss'>{t('evals.existingFeedItem')}</option>}
          <option value='custom'>{t('evals.customText')}</option>
        </NativeSelect>
      </Label>
      {custom && grader !== 'story_post' ? (
        <Label className='grid gap-1.5'>
          {t('evals.text')}
          <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- AddCase guards this field even while closed
            className='block w-full'
            name='source'
            defaultValue={source}
            required
            maxLength={10000}
          />
        </Label>
      ) : (
        <Label className='grid gap-1.5'>
          {custom && t('evals.storyTitle')}
          {kind === 'post' && t('evals.postId')}
          {kind === 'rss' && t('evals.feedItemId')}
          {kind === 'story' && t('evals.storyId')}
          <Input
            key={kind}
            name='source'
            defaultValue={source}
            required
            maxLength={custom ? 500 : 10000}
          />
        </Label>
      )}
    </>
  )
}
