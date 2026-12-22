import { notFound } from 'next/navigation'
import { isTopicTagSegment } from '@/components/tags/tag-relation-configs'
import { ManageTopicTags } from '@/components/tags/manage-topic-tags'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.posts.postDetailTabs.manageTags_7a3cc33f',
)

export default async function TopicTagsPage({
  params,
}: {
  params: Promise<{ id: string; objectType: string }>
}) {
  const { id, objectType } = await params
  if (!isTopicTagSegment(objectType)) {
    notFound()
  }
  return (
    <ManageTopicTags
      topicId={id}
      objectType={objectType}
    />
  )
}
