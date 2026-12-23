import { renderOptionalSection } from '@/components/shared/stream-section'
import { PaginatedEntityTagList } from './paginated-entity-tag-list'
import { projectTopicTagPreview } from '@/lib/api/merge-entity-relations'
import { getTopicRelationPreview } from '@/lib/api/server'
import { Card } from '@/components/ui/card'
import { TagList } from './tag-list'
import type { Topic } from '@/types/topics'
import { topicTagsHref } from '@/lib/links/entity-href'
import { getTranslations } from '@/lib/i18n/get-translations'
import { ManageTagsDialog } from './manage-tags-dialog'

interface TopicUrlTagAsideProps {
  topic: Topic
  isAuthenticated: boolean
  predicate: 'landing_page' | 'terms_of_service'
  segment: string
  title: string
}

export async function TopicUrlTagAside({
  topic,
  isAuthenticated,
  predicate,
  segment,
  title,
}: TopicUrlTagAsideProps) {
  const translations = getTranslations()
  return renderOptionalSection(
    getTopicRelationPreview(topic.id, predicate),
    'topic-url-tag',
    async response => {
      const t = await translations
      const { relations, electionVotes, continuingPage } = projectTopicTagPreview(response)
      if (!continuingPage && relations.length === 0 && !isAuthenticated) return null

      return (
        <Card className='p-4'>
          <div className='mb-3 flex items-center justify-between'>
            <h2 className='text-sm font-semibold'>{title}</h2>
            {isAuthenticated && (
              <ManageTagsDialog
                entityType='topic'
                entityId={topic.id}
                predicate={predicate}
                objectType='url'
                label={title}
                heading={title}
                dialogTitle={t('extracted.tags.topicUrlTagAside.manage_5a234448')}
                triggerLabel={t('extracted.tags.topicUrlTagAside.manage_5a234448')}
                manageHref={topicTagsHref(topic, segment)}
                loadingText={t('extracted.tags.manageTagsDialog.loading_47d2a515')}
                errorText={t('extracted.tags.manageTagsDialog.errorLoadingTags_8c1f5154')}
                isAuthenticated={isAuthenticated}
              />
            )}
          </div>
          {continuingPage ? (
            <PaginatedEntityTagList
              entityType='topic'
              entityId={topic.id}
              predicate={predicate}
              objectType='url'
              initialData={continuingPage}
              showVoting={isAuthenticated}
              isAuthenticated={isAuthenticated}
            />
          ) : relations.length > 0 ? (
            <TagList
              t={t}
              relations={relations}
              electionVotes={electionVotes}
              objectType='url'
              showVoting={isAuthenticated}
              isAuthenticated={isAuthenticated}
            />
          ) : (
            <div className='text-sm text-muted-foreground'>
              {t('extracted.tags.topicUrlTagAside.noTitleSet_1c420825', {
                title: title.toLowerCase(),
              })}
            </div>
          )}
        </Card>
      )
    },
  )
}
