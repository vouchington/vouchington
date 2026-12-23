/**
 * Semantic search needs a signed-in user: each new query costs an embedding call and a vector scan.
 * A signed-out request searches the same words as text instead, unless it already has a text query.
 * Apply it before parsing, because semantic and text searches use different cursors.
 */
export function toSignedOutSearchQuery(query: Record<string, unknown>): Record<string, unknown> {
  const { semantic_search_query: semanticQuery, ...rest } = query
  if (semanticQuery === undefined) return query
  if (rest.text_search_query !== undefined || rest.q !== undefined) return rest
  return { ...rest, text_search_query: semanticQuery }
}
