/**
 * Whether Comments is the only tab a post's viewer gets. A bar holding just that link offers no
 * choice, so the page leaves it out and puts the comment count on the comments heading instead.
 */
export function isCommentsTabAlone({
  commentCount,
  isAuthenticated,
}: {
  commentCount: number | null
  isAuthenticated: boolean
}): boolean {
  // Manage Tags, the other tab, is offered to signed-in viewers.
  return commentCount !== null && !isAuthenticated
}
