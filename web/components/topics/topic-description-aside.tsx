import { Card } from '@/components/ui/card'
import { MARKDOWN_CONTENT_FEATURES_UTM } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { UserLink } from '@/components/users/user-link'
import type { TopicContentUpdate } from '@/types/topics'
import type { getTranslations } from '@/lib/i18n/get-translations'
import { getUserLabel } from '@/lib/users/user-helpers'
import { formatUtcDate } from '@ts-shared/utils/format'

interface TopicDescriptionAsideProps {
  t: Awaited<ReturnType<typeof getTranslations>>
  uiLocale: string
  html: string
  topicName: string
  contentUpdate?: TopicContentUpdate | null
  contentLanguage?: string | null
}

export function TopicDescriptionAside({
  t,
  uiLocale,
  html,
  topicName,
  contentUpdate,
  contentLanguage,
}: TopicDescriptionAsideProps) {
  if (!html && !contentUpdate) return null
  return (
    <Card className='p-4 space-y-2'>
      <h3 className='text-sm font-semibold wrap-anywhere'>
        {t('extracted.topics.topicDescriptionAside.aboutTopicname_568ddb3c', { topicName })}
      </h3>
      {html && (
        <MarkdownContent
          html={html}
          className='text-xs text-muted-foreground [contain:inline-size]'
          features={MARKDOWN_CONTENT_FEATURES_UTM}
          lang={contentLanguage ?? undefined}
        />
      )}
      {contentUpdate && (
        <p className='text-xs text-muted-foreground'>
          {t('extracted.topics.topicDescriptionAside.updatedOnDateBy_49f1f3ef', {
            date: formatUtcDate(contentUpdate.updated_at, uiLocale),
          })}{' '}
          <UserLink
            data-pw='topic-description-aside-user-link'
            user={contentUpdate.updated_by}
            className='font-medium text-foreground hover:underline'
          >
            {getUserLabel(contentUpdate.updated_by, t('shared.user.deletedUser'))}
          </UserLink>
        </p>
      )}
    </Card>
  )
}
