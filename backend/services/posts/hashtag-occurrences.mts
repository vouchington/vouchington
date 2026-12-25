import { getMarkdownHashtags } from './markdown-hashtags.mts'
import type { CreatePostUpdates } from './types.mts'
import { normalizeHashtag } from '@ts-shared/utils'
import { maskHashtagBearingUrls } from '@modules/utils'

export type HashtagSource = 'title' | 'markdown' | 'explicit'
export type HashtagOccurrence = {
  key: string
  authored: string
  source: HashtagSource
}

export async function getPostHashtagOccurrences(
  updates: CreatePostUpdates,
): Promise<HashtagOccurrence[]> {
  const markdown = await getMarkdownHashtags(updates.markdown ?? '')
  return [
    ...extractHashtagsFromTitle(updates.title ?? ''),
    ...markdown.map((tag): HashtagOccurrence => ({ ...tag, source: 'markdown' })),
    ...(updates.categories ?? []).flatMap(category =>
      category.type === 'hashtag' ? extractExplicitHashtag(category.hashtag) : [],
    ),
  ]
}

function extractHashtagsFromTitle(input: string): HashtagOccurrence[] {
  const occurrences: HashtagOccurrence[] = []
  for (const match of maskHashtagBearingUrls(input).matchAll(
    /(^|[^A-Za-z0-9_-])(#[A-Za-z0-9._-]+)(?=$|[^\p{L}\p{N}_-])/gu,
  )) {
    const authored = match[2]!.replace(/(?<![._-])[._-]+$/, '')
    const normalized = normalizeHashtag(authored)
    if (normalized) occurrences.push({ key: normalized.key, authored, source: 'title' })
  }
  return occurrences
}

export function extractExplicitHashtag(input: string): HashtagOccurrence[] {
  const normalized = normalizeHashtag(input)
  return normalized
    ? [{ key: normalized.key, authored: normalized.authored, source: 'explicit' }]
    : []
}
