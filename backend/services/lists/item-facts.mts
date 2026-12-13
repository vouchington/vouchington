// Both insert and duplicate lookup bind the entity IDs at $2.
export const rssItemFacts = `
      SELECT rfi.id AS entity_id, rfi.media_type::text AS media_type,
        COALESCE(NULLIF(BTRIM(rfi.data->>'title'), ''), article_url.url) AS entity_label,
        NULL::text AS label_markdown, NULL::text AS label_summary
      FROM rss_feed_items rfi
      JOIN urls article_url ON article_url.id = rfi.url_id
      WHERE rfi.id = ANY($2::uuid[])
    `

const postLabel = `COALESCE(NULLIF(BTRIM(post.title), ''),
    (SELECT MIN(slug) FROM post_slugs WHERE post_id = post.id))`
export const postItemFacts = `
    SELECT post.id AS entity_id, NULL::text AS media_type,
    ${postLabel} AS entity_label,
    CASE WHEN ${postLabel} IS NULL THEN post.markdown END AS label_markdown,
    CASE WHEN ${postLabel} IS NULL THEN post.ai_summary_markdown END AS label_summary
    FROM posts post
    WHERE post.id = ANY($2::uuid[])
  `

const candidateLabel = `COALESCE(NULLIF(BTRIM(candidate_post.title), ''),
    (SELECT MIN(slug) FROM post_slugs WHERE post_id = candidate_post.id))`
export const candidatePostFacts = `${candidateLabel} AS entity_label,
    CASE WHEN ${candidateLabel} IS NULL THEN candidate_post.markdown END AS label_markdown,
    CASE WHEN ${candidateLabel} IS NULL THEN candidate_post.ai_summary_markdown END AS label_summary`
