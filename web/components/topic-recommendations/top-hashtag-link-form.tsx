import { TopicAutocomplete } from '@/components/posts/topic-autocomplete'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export type SelectedTopic = { id: string; name: string } | null

export function TopHashtagLinkForm({
  onCancel,
  onLink,
  onSelect,
  saving,
  selectedTopic,
}: {
  onCancel: () => void
  onLink: () => void
  onSelect: (topic: SelectedTopic) => void
  saving: boolean
  selectedTopic: SelectedTopic
}) {
  const t = useTranslations()
  return (
    <div className='flex flex-col gap-2 rounded-md border p-3'>
      <TopicAutocomplete
        value={selectedTopic?.id ?? null}
        label={selectedTopic?.name ?? ''}
        disabled={saving}
        onChange={(id, name) => onSelect(id ? { id, name } : null)}
      />
      <div className='flex gap-2'>
        <Button
          data-pw='top-hashtag-link-form-link-topic'
          type='button'
          loading={saving}
          disabled={saving || !selectedTopic}
          onClick={onLink}
        >
          {t('extracted.topicRecommendations.topHashtags.linkTopic_4d3e8c3d')}
        </Button>
        <Button
          data-pw='top-hashtag-link-form-cancel'
          type='button'
          variant='outline'
          onClick={onCancel}
        >
          {t('extracted.topicRecommendations.topicRecommendationForm.cancel_19766ed6')}
        </Button>
      </div>
    </div>
  )
}
