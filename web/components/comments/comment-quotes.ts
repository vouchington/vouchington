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
  const pending = [fragment.childNodes]
  let changed = false
  while (pending.length) {
    const siblings = pending.pop()!
    const elements = siblings.filter(node => 'tagName' in node)
    for (const element of elements) pending.push(element.childNodes)
    for (const [index, node] of elements.entries()) {
      if (node.tagName !== 'blockquote') continue
      const next = elements[index + 1]
      if (next?.tagName !== 'p') continue
      const link = next.childNodes[0]
      if (!link || !('tagName' in link) || link.tagName !== 'a') continue
      const href = link.attrs.find(attr => attr.name === 'href')?.value
      if (ids.some(id => href?.endsWith(`/comment/${id}`))) {
        siblings.splice(siblings.indexOf(node), 1)
        changed = true
      }
    }
  }
  return changed ? serialize(fragment) : html
}
