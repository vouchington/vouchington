import { TagList } from './tag-list'
import { Card } from '@/components/ui/card'
import type { Post } from '@/types/posts'
import type {
  EntityRelation,
  EntityRelationVote,
  EntityRelationsResponse,
} from '@/lib/api/entity-relations'
import { postTagsHref } from '@/lib/links/entity-href'
import type { useTranslations } from '@/lib/i18n/use-translations'
import { ManageTagsDialog } from './manage-tags-dialog'
import { PaginatedEntityTagList } from './paginated-entity-tag-list'

type PostRelatedAsideKind = 'posts' | 'topics' | 'urls'

export interface PostRelatedEntityAsideContentProps {
  post: Post
  relations: EntityRelation[]
  electionVotes?: Record<string, EntityRelationVote>
  showManageButton: boolean
  showVoting?: boolean
  isAuthenticated?: boolean
  t: ReturnType<typeof useTranslations>
  response?: EntityRelationsResponse
  kind: PostRelatedAsideKind
}

type PostRelationObjectType = 'post' | 'topic' | 'url'

interface AsideCopy {
  title: string
  manage: string
  predicate: 'related' | 'category'
  objectType: PostRelationObjectType
}

function asideCopy(
  kind: PostRelatedAsideKind,
  t: PostRelatedEntityAsideContentProps['t'],
): AsideCopy {
  if (kind === 'posts') {
    return {
      title: t('extracted.tags.postRelatedPostsAsideContent.relatedPosts_bddb629f'),
      manage: t('extracted.tags.postRelatedPostsAsideContent.manage_5a234448'),
      predicate: 'related',
      objectType: 'post',
    }
  }
  if (kind === 'topics') {
    return {
      title: t('extracted.tags.postRelatedTopicsAsideContent.categories_b8b1d894'),
      manage: t('extracted.tags.postRelatedTopicsAsideContent.manage_5a234448'),
      predicate: 'category',
      objectType: 'topic',
    }
  }
  return {
    title: t('extracted.tags.postRelatedUrlsAsideContent.relatedLinks_e9bb3cb1'),
    manage: t('extracted.tags.postRelatedUrlsAsideContent.manage_5a234448'),
    predicate: 'related',
    objectType: 'url',
  }
}

function AsideHeading({ kind, title }: { kind: PostRelatedAsideKind; title: string }) {
  const className = 'text-sm font-semibold'
  if (kind === 'posts') {
    return (
      <h2
        className={className}
        data-pw='post-related-posts-heading'
      >
        {title}
      </h2>
    )
  }
  if (kind === 'topics') {
    return (
      <h2
        className={className}
        data-pw='post-related-topics-heading'
      >
        {title}
      </h2>
    )
  }
  return <h2 className={className}>{title}</h2>
}

export function PostRelatedEntityAsideContent({
  post,
  relations,
  electionVotes,
  showManageButton,
  showVoting = true,
  isAuthenticated = false,
  t,
  response,
  kind,
}: PostRelatedEntityAsideContentProps) {
  const copy = asideCopy(kind, t)
  const loadingText = t('extracted.tags.manageTagsDialog.loading_47d2a515')
  const errorText = t('extracted.tags.manageTagsDialog.errorLoadingTags_8c1f5154')
  const body = (
    <>
      <div className='mb-3 flex items-center justify-between'>
        <AsideHeading
          kind={kind}
          title={copy.title}
        />
        {showManageButton && (
          <ManageTagsDialog
            entityType='post'
            entityId={post.id}
            predicate={copy.predicate}
            objectType={copy.objectType}
            label={copy.title}
            heading={copy.title}
            dialogTitle={copy.manage}
            triggerLabel={copy.manage}
            manageHref={postTagsHref(post, copy.objectType)}
            loadingText={loadingText}
            errorText={errorText}
            isAuthenticated={isAuthenticated}
            showVoting={showVoting}
          />
        )}
      </div>
      {response ? (
        <PaginatedEntityTagList
          entityType='post'
          entityId={post.id}
          predicate={copy.predicate}
          objectType={copy.objectType}
          initialData={response}
          showVoting={showVoting}
          isAuthenticated={isAuthenticated}
        />
      ) : (
        <TagList
          relations={relations}
          electionVotes={electionVotes}
          objectType={copy.objectType}
          showVoting={showVoting}
          isAuthenticated={isAuthenticated}
          t={t}
        />
      )}
    </>
  )
  return kind === 'topics' ? (
    <Card
      className='p-4'
      data-pw='post-related-topics-aside'
    >
      {body}
    </Card>
  ) : (
    <Card className='p-4'>{body}</Card>
  )
}
