import { parseFragment, serialize } from 'parse5'
import type { Post } from '@/types/posts'

export function foldedCommentIds(posts: Record<string, Post>) {
  return Object.values(posts).flatMap(post =>
    !post.is_anonymous && post.comment_fold_reason ? [post.id] : [],
  )
}

// buildQuoteMarkdown writes a blockquote followed by a paragraph linking to its source.
// Keep the attribution and the author's own words. Free-form quotations have no source id.
export function omitFoldedQuotes(html: string, ids: readonly string[]) {
  if (!ids.length || !html.includes('<blockquote')) return html
  const fragment = parseFragment(html)
  const elements = fragment.childNodes.filter(node => 'tagName' in node)
  const count = fragment.childNodes.length
  for (const [index, node] of elements.entries()) {
    if (node.tagName !== 'blockquote') continue
    const next = elements[index + 1]
    if (next?.tagName !== 'p') continue
    const link = next.childNodes[0]
    if (!link || !('tagName' in link) || link.tagName !== 'a') continue
    const href = link.attrs.find(attr => attr.name === 'href')?.value
    if (ids.some(id => href?.endsWith(`/comment/${id}`)))
      fragment.childNodes.splice(fragment.childNodes.indexOf(node), 1)
  }
  return count === fragment.childNodes.length ? html : serialize(fragment)
}
