import type { Translator } from '@ts-shared/ui-messages'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import type { Post } from '@/types/posts'
import { ExperienceDetail } from '../experience-detail'
import { ExperienceSeriesLinks } from '../experience-series-links'

export function PostCardExperience({ post, t }: { post: Post; t: Translator }) {
  return (
    <>
      {post.experience_template_key && (
        <ExperienceDetail
          vertical={post.experience_template_key as ExperienceTemplateKey}
          structuredData={post.structured_data}
          labels={{
            creditCard: t('extracted.posts.experienceDetail.creditCardExperience_7ab2e7d7'),
            bankAccount: t('extracted.posts.experienceDetail.bankAccountExperience_06847f5e'),
          }}
        />
      )}
      {post.experience_series_preview && (
        <ExperienceSeriesLinks
          label={t('shared.experienceSeries.latest')}
          untitled={t('shared.experienceSeries.untitled')}
          members={post.experience_series_preview}
          currentPostId={post.id}
        />
      )}
    </>
  )
}
