import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import {
  firstSanitizableRssTextField,
  firstVisibleRssTextField,
} from '@modules/utils/rss-text-fields'
import { write } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'

// ECMAScript WhiteSpace and LineTerminator characters used by String.prototype.trim().
const captionTrimCharacters =
  '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a' +
  '\u2028\u2029\u202f\u205f\u3000\ufeff'

export type DirectSource =
  | { kind: 'custom'; title: string; body: string; publishedAt?: string; feedTitle?: string }
  | { kind: 'post'; id: string }

type StorySource = { kind: 'story'; id: string; title: string; body: string }

export async function loadRssInput(
  id: string,
  options?: { storyChoice?: boolean; feedTitle?: string; publishedAt?: string },
) {
  const { rows } = await write<{ fields: unknown[]; title: string; media_type: string }>(
    options?.storyChoice
      ? sql`/* evalRssBody */
          SELECT jsonb_build_array(data->'description', data->'media:description') AS fields,
            COALESCE(data->>'title', '') AS title,
            COALESCE(data->>'media_type', 'article') AS media_type
          FROM rss_feed_items WHERE id = ${id} AND deleted_at IS NULL`
      : sql`/* evalRssBody */
          SELECT jsonb_build_array(data->'content:encoded', data->'content', data->'description', data->'summary',
            data->'media:description') AS fields,
            COALESCE(data->>'title', '') AS title,
            COALESCE(data->>'media_type', 'article') AS media_type
          FROM rss_feed_items WHERE id = ${id} AND deleted_at IS NULL`,
  )
  const item = rows[0]
  assert(item, 409, 'RSS source unavailable')
  return {
    kind: 'rss' as const,
    id,
    title: item.title,
    body: options?.storyChoice
      ? firstVisibleRssTextField(item.fields)
      : await firstSanitizableRssTextField(item.fields),
    mediaType: item.media_type,
    feedTitle: options?.feedTitle,
    publishedAt: options?.publishedAt,
  }
}

// Project classifier inputs explicitly. In particular, never serialize a post, RSS payload,
// candidate object or user-supplied snapshot wholesale.
export function caseSource(
  source: DirectSource | StorySource | Awaited<ReturnType<typeof loadRssInput>>,
) {
  if (source.kind === 'custom') {
    return sql`SELECT ${source.title}::text, ${source.body}::text, 'custom'::eval_source_visibilities,
      NULL::uuid, NULL::uuid, NULL::uuid,
      jsonb_strip_nulls(jsonb_build_object(
        'published_at', ${source.publishedAt ?? null}::text,
        'rss_feed_title', ${source.feedTitle ?? null}::text
      ))`
  }
  if (source.kind === 'story') {
    // Recheck that the story is still live. Like a story post, it is public only while one of
    // its articles has a discoverable source.
    return sql`SELECT ${source.title}::text, ${source.body}::text,
      CASE WHEN EXISTS (
        SELECT 1 FROM rss_feed_items story_item
        WHERE story_item.story_id = s.id AND story_item.deleted_at IS NULL AND `.append(
      itemHasDiscoverableSourceSql('story_item.id'),
    ).append(sql`
      ) THEN 'public' ELSE 'restricted' END::eval_source_visibilities,
      NULL::uuid, NULL::uuid, NULL::uuid, '{}'::jsonb
      FROM stories s WHERE s.id = ${source.id} AND s.deleted_at IS NULL`)
  }
  if (source.kind === 'rss') {
    // Insert the captured inputs together and recheck that the source is still live.
    return sql`SELECT ${source.title}::text, ${source.body}::text,
      'public'::eval_source_visibilities, NULL::uuid, id, NULL::uuid,
      jsonb_strip_nulls(jsonb_build_object(
        'rss_media_type', ${source.mediaType}::text,
        'published_at', ${source.publishedAt ?? null}::text,
        'rss_feed_title', ${source.feedTitle ?? null}::text
      ))
      FROM rss_feed_items WHERE id = ${source.id} AND deleted_at IS NULL`
  }
  return sql`SELECT p.title, p.markdown,
    CASE WHEN c.visibility = 'private' THEN 'private'
         WHEN p.privacy <> 'public' OR p.broadcast <> 'everyone' OR p.approved_at IS NULL
           OR root.privacy <> 'public' OR root.broadcast <> 'everyone' OR root.approved_at IS NULL
           OR NOT `.append(
    buildDirectPostEligibilityFilter('p', 'root', {
      currentUserId: null,
      isModerationStaff: false,
    }),
  ).append(sql`
         THEN 'restricted' ELSE 'public' END::eval_source_visibilities,
    p.id, NULL::uuid, c.id,
    CASE WHEN cardinality(extra.texts)>0 THEN jsonb_build_object('moderation_texts',extra.texts)
      ELSE '{}'::jsonb END
    FROM posts p JOIN posts root ON root.id = COALESCE(p.root_post_id, p.id)
    JOIN view_posts v ON v.id=p.id
    CROSS JOIN LATERAL (
      SELECT array_remove(ARRAY[NULLIF(concat_ws(chr(10),v.experience_bonus_requirements,
        v.experience_outcome_text),'')],NULL) || ARRAY(
          SELECT 'Image ' || n || ' caption: ' || trimmed.caption
          FROM json_array_elements(v.images) WITH ORDINALITY AS images(image,n)
          CROSS JOIN LATERAL (SELECT btrim(image->>'caption', ${captionTrimCharacters}) AS caption) trimmed
          WHERE trimmed.caption <> '' ORDER BY n
        ) AS texts
    ) extra
    LEFT JOIN communities c ON c.id = COALESCE(p.community_id, root.community_id)
    WHERE p.id = ${source.id} AND p.deleted_at IS NULL AND root.deleted_at IS NULL
      AND c.deleted_at IS NULL`)
}
