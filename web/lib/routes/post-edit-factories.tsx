/**
 * Factory functions for post edit and tags management routes.
 *
 * Each factory closes over a hardcoded postType/slug constant, eliminating the
 * runtime check that was needed in the old catch-all dynamic segment.
 */

import { requestLoginHref } from '@/lib/auth/request-login-href'
import { notFound, redirect } from 'next/navigation'

import { EditPostPage } from '@/components/posts/edit-post-page'
import { ManagePostTags } from '@/components/tags/manage-post-tags'
import { getPost } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { type EditablePostType, isEditablePostType } from '@/lib/post-editability'
import type { MessageKey } from '@ts-shared/ui-messages'
import type { PostType } from '@/types/posts'

interface DetailPageProps {
  params: Promise<{ id: string }>
}
interface TagsPageProps {
  params: Promise<{ id: string; objectType: string }>
}

const editTitles = {
  review: 'shared.pageTitle.editReview',
  discussion: 'shared.pageTitle.editDiscussion',
  experience: 'shared.pageTitle.editExperience',
  article: 'shared.pageTitle.editArticle',
  blog_post: 'shared.pageTitle.editBlogPost',
} satisfies Record<EditablePostType, MessageKey>

export function createPostEditPage(postType: PostType, _slug: string) {
  if (!isEditablePostType(postType)) {
    throw new Error(`createPostEditPage called with non-editable post type: ${postType}`)
  }

  const title = editTitles[postType]
  const generateMetadata = translatedNoIndexMetadata(title)

  const PostEditRoutePage = async ({ params }: DetailPageProps) => {
    const [{ id }, t] = await Promise.all([params, getTranslations()])
    return (
      <EditPostPage
        id={id}
        postType={postType}
        title={t(title)}
      />
    )
  }

  return { generateMetadata, default: PostEditRoutePage }
}

export function createPostTagsPage(postType: PostType, slug: string) {
  async function PostTagsRoutePage({ params }: TagsPageProps) {
    const { id, objectType } = await params

    if (objectType !== 'topic' && objectType !== 'post' && objectType !== 'url') notFound()

    const currentUser = await getCurrentUser()
    if (!currentUser) redirect(await requestLoginHref())

    const [postData, t] = await Promise.all([getPost(id), getTranslations()])
    if (!postData || postData.post.post_type !== postType) notFound()
    // A moderator reading a removed post, or an author reading a rejected one, cannot tag it.
    if (
      postData.community_review_state === 'community_removed' ||
      postData.community_review_state === 'community_rejected'
    )
      notFound()

    return (
      <ManagePostTags
        t={t}
        postData={postData}
        hideDownCount={!canCurrentUserSeeDownvotes(currentUser)}
        slug={slug}
        objectType={objectType}
      />
    )
  }

  return { default: PostTagsRoutePage }
}
