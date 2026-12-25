/** Every post type with a public page, and the first path segment of that page. */
export const POST_PAGE_SEGMENTS = {
  article: 'article',
  blog_post: 'blog-post',
  discussion: 'discussion',
  experience: 'experience',
  link: 'link',
  review: 'review',
  story: 'story',
} as const

export function hasPostPage(postType: string): postType is keyof typeof POST_PAGE_SEGMENTS {
  return Object.hasOwn(POST_PAGE_SEGMENTS, postType)
}

/** The path of a post's page. A type without one falls back to the discussion page. */
export function getPostPagePath(postType: string, slugOrId: string): string {
  const segment = hasPostPage(postType) ? POST_PAGE_SEGMENTS[postType] : 'discussion'
  return `/${segment}/${slugOrId}`
}
