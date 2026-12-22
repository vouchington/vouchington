export const expectedLivePostTopicQueries = {
  post_data_topics: `/* listLivePostTopicPage:post_data_topics */
      SELECT source.topic_id::text AS cursor, source.topic_id AS topic_id
      FROM post_experience_topics source
      WHERE source.post_id = $1::uuid
        AND source.topic_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY source.topic_id LIMIT $3`,
  post_review_topics: `/* listLivePostTopicPage:post_review_topics */
      SELECT source.topic_id::text AS cursor, source.topic_id AS topic_id
      FROM post_review_topic_ratings source
      WHERE source.post_id = $1::uuid
        AND source.topic_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY source.topic_id LIMIT $3`,
  post_topic_relations: `/* listLivePostTopicPage:post_topic_relations */
      SELECT source.object_id::text AS cursor, source.object_id AS topic_id
      FROM relation__post__category__topic source
      WHERE source.subject_id = $1::uuid
        AND source.object_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND source.deleted_at IS NULL
      ORDER BY source.object_id LIMIT $3`,
  post_alias_relations: `/* listLivePostTopicPage:post_alias_relations */
      SELECT source.object_id::text AS cursor, alias.topic_id AS topic_id
      FROM relation__post__category__topic_alias source
      LEFT JOIN topic_aliases alias ON alias.id = source.object_id
      WHERE source.subject_id = $1::uuid
        AND source.object_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
        AND source.deleted_at IS NULL AND source.votes_score_net > 0
      ORDER BY source.object_id LIMIT $3`,
  post_alias_sources: `/* listLivePostTopicPage:aliasSources */
      SELECT authored.topic_alias_id AS alias_id, authored.source,
        alias.topic_id
      FROM post_topic_alias_sources authored
      LEFT JOIN topic_aliases alias ON alias.id = authored.topic_alias_id
      WHERE authored.post_id = $1::uuid
        AND (authored.topic_alias_id, authored.source) >
          (COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid),
            $3::post_topic_alias_source_types)
      ORDER BY authored.topic_alias_id, authored.source LIMIT $4`,
} as const
