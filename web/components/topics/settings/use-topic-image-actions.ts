import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import { updateTopic } from '@/lib/api/client/topics'
import type { TopicEditState } from './topic-edit-model'
import {
  IMAGE_PLACEMENT_LIMIT_MESSAGE,
  IMAGE_PLACEMENT_LIMIT_REACHED,
} from '@/lib/api/image-placement-limit'

type Action = Partial<TopicEditState>
type Dispatch = (action: Action) => void

export function useTopicImageActions({
  dispatch,
  id,
  state,
}: {
  dispatch: Dispatch
  id: string
  state: TopicEditState
}) {
  const t = useTranslations()
  const updateImage = async (field: 'hero_image_id' | 'logo_image_id', imageId: string | null) => {
    const savingField = field === 'logo_image_id' ? 'logoSaving' : 'heroSaving'
    dispatch({ [savingField]: true })
    try {
      const { topic: updated } = await updateTopic(id, { [field]: imageId })
      dispatch({ topic: { ...state.topic!, ...updated } })
      if (field === 'logo_image_id') {
        onSuccess(
          imageId === null
            ? t('shared.topicImage.logoRemoved')
            : t('shared.topicImage.logoUpdated'),
        )
      } else {
        onSuccess(
          imageId === null
            ? t('shared.topicImage.heroRemoved')
            : t('shared.topicImage.heroUpdated'),
        )
      }
    } catch (err) {
      onError(err, {
        fallback:
          imageId === null
            ? t('shared.topicImage.removeFailed')
            : t('shared.topicImage.updateFailed'),
        displayMessageByCode: { [IMAGE_PLACEMENT_LIMIT_REACHED]: t(IMAGE_PLACEMENT_LIMIT_MESSAGE) },
        tags: { form: 'admin-topic-images' },
      })
    } finally {
      dispatch({ [savingField]: false })
    }
  }

  return {
    handleHeroRemoved: () => updateImage('hero_image_id', null),
    handleHeroUploaded: (imageId: string) => updateImage('hero_image_id', imageId),
    handleLogoRemoved: () => updateImage('logo_image_id', null),
    handleLogoUploaded: (imageId: string) => updateImage('logo_image_id', imageId),
  }
}
