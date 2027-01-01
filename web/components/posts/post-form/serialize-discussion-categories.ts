type CategoryInput = { type: 'topic'; topic_id: string } | { type: 'hashtag'; hashtag: string }
export function serializeDiscussionCategories(
  categories: Array<{ topicId: string; hashtag: string }>,
): CategoryInput[] {
  const serialized: CategoryInput[] = []
  for (const category of categories) {
    if (category.topicId) {
      serialized.push({ type: 'topic', topic_id: category.topicId })
      continue
    }
    const hashtag = category.hashtag.trim()
    if (hashtag) serialized.push({ type: 'hashtag', hashtag })
  }
  return serialized
}
