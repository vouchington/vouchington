type ProofRating = { topic_id: string; rating: number }

/** Match the structured fields rendered on the post to those bound to a proof review token. */
export function serializePostProofFacts(post: {
  experience_template_key?: string | null
  structured_data?: unknown
  review_topic_ratings?: readonly ProofRating[] | null
}): string {
  const ratings = (post.review_topic_ratings ?? [])
    .map(({ topic_id, rating }) => ({ topic_id, rating }))
    .toSorted((left, right) => left.topic_id.localeCompare(right.topic_id))
  const facts = [post.structured_data ?? null, ratings]
  if (post.experience_template_key) facts.push(post.experience_template_key)
  return JSON.stringify(facts, (_, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
    const object = value as Record<string, unknown>
    return Object.fromEntries(
      Object.keys(object)
        .toSorted()
        .map(key => [key, object[key]]),
    )
  })
}
