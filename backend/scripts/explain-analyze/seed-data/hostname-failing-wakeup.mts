import onError from '@modules/on-error'
import { write } from '@data-stores/psql'
import { seedUuid } from './common.mts'

export const FAILING_WAKEUP_BUCKET_DAYS = 18_012
export const INELIGIBLE_FAILURES_PER_HOST = 128
export const FAILING_WAKEUP_HOST_IDS = [seedUuid(9_695_000, '02'), seedUuid(9_695_001, '02')]
const feedTopicIds = [seedUuid(9_695_000, '04'), seedUuid(9_695_001, '04')]
const dayMs = 86_400_000

export async function withHostnameFailingWakeupFixture(
  sweepStartedAt: string,
  run: () => Promise<void>,
): Promise<void> {
  const sweepMs = new Date(sweepStartedAt).getTime()
  let runError: Error | undefined
  let cleanupError: Error | undefined
  try {
    await write(
      `/* seedExplainHostnameFailingWakeupHosts */ INSERT INTO url_hostnames
         (id, hostname, age_threshold_days, crawl_swept_at)
       SELECT id, 'failing-wakeup-' || ordinal || '.example.com', $2::smallint, $3::timestamptz
       FROM unnest($1::uuid[]) WITH ORDINALITY AS host(id, ordinal)`,
      [FAILING_WAKEUP_HOST_IDS, FAILING_WAKEUP_BUCKET_DAYS, new Date(sweepMs - dayMs)],
    )
    const { rows: urls } = await write<{ id: string; hostname_id: string; pathname: string }>(
      `/* seedExplainHostnameFailingWakeupUrls */ INSERT INTO urls (hostname_id, url, pathname, search_params)
       SELECT host.id, 'https://' || host.hostname || '/' || n, '/' || n, '{}'::jsonb
       FROM url_hostnames host
       CROSS JOIN generate_series(0, $2::int - 1 + (host.id = $3::uuid)::int) n
       WHERE host.id = ANY($1::uuid[])
       RETURNING id, hostname_id, pathname`,
      [FAILING_WAKEUP_HOST_IDS, INELIGIBLE_FAILURES_PER_HOST, FAILING_WAKEUP_HOST_IDS[1]],
    )
    const feedUrls = FAILING_WAKEUP_HOST_IDS.map(
      hostId => urls.find(url => url.hostname_id === hostId && url.pathname === '/0')!.id,
    )
    const eligibleId = urls.find(url => url.pathname === `/${INELIGIBLE_FAILURES_PER_HOST}`)!.id
    const referralUrls = urls
      .filter(url => url.pathname !== '/0' && url.id !== eligibleId)
      .map(url => url.id)
    await write(
      `/* seedExplainHostnameFailingWakeupFeedTopics */ INSERT INTO topics
         (id, name, slug, created_via, gemini_embedding_2_content_sha256, bedrock_nova_multimodal_v1_content_sha256)
       SELECT id, 'Wakeup feed ' || ordinal, 'explain-wakeup-feed-' || ordinal, 'system',
         decode(repeat('00', 32), 'hex'), decode(repeat('00', 32), 'hex')
       FROM unnest($1::uuid[]) WITH ORDINALITY AS topic(id, ordinal)`,
      [feedTopicIds],
    )
    await write(
      `/* seedExplainHostnameFailingWakeupFeeds */ INSERT INTO rss_feeds
         (topic_id, rss_feed_url_id, created_via)
       SELECT topic_id, url_id, 'system' FROM unnest($1::uuid[], $2::uuid[]) AS feed(topic_id, url_id)`,
      [feedTopicIds, feedUrls],
    )
    await write(
      `/* seedExplainHostnameFailingWakeupReferrals */ INSERT INTO user_referral_program_links
         (referral_program_topic_id, user_id, url_id, activated_at, created_via)
       SELECT program.topic_id, owner.id, url_id, CURRENT_TIMESTAMP, 'system'
       FROM unnest($1::uuid[]) AS input(url_id)
       CROSS JOIN (SELECT topic_id FROM referral_program_topics ORDER BY topic_id LIMIT 1) program
       CROSS JOIN (SELECT id FROM users ORDER BY id LIMIT 1) owner`,
      [referralUrls],
    )
    // Put the eligible failure after the entire excluded prefix in the failing index.
    await write(
      `/* seedExplainHostnameFailingWakeupState */ UPDATE url_crawl_states
       SET last_fetch_failed_at = $2::timestamptz + CASE WHEN url_id = $3::uuid
         THEN INTERVAL '1 second' ELSE INTERVAL '0' END
       WHERE url_id = ANY($1::uuid[])`,
      [urls.map(url => url.id), new Date(sweepMs - 8 * dayMs), eligibleId],
    )
    await analyzeFailingWakeupTables()
    await run()
  } catch (err) {
    runError = err instanceof Error ? err : new Error(String(err))
  } finally {
    try {
      // Hostname deletion cascades to URLs and their crawl states, RSS feeds, and referral links.
      await write(
        '/* cleanupExplainHostnameFailingWakeupHosts */ DELETE FROM url_hostnames WHERE id = ANY($1::uuid[])',
        [FAILING_WAKEUP_HOST_IDS],
      )
      await write(
        `/* cleanupExplainHostnameFailingWakeupFeedTopics */
         WITH removed AS (DELETE FROM topics WHERE id = ANY($1::uuid[]) RETURNING id)
         DELETE FROM retained_topic_identities identity USING removed WHERE identity.id = removed.id`,
        [feedTopicIds],
      )
      await analyzeFailingWakeupTables()
    } catch (err) {
      cleanupError = err instanceof Error ? err : new Error(String(err))
    }
  }
  if (runError !== undefined) {
    if (cleanupError !== undefined) onError(cleanupError)
    throw runError
  }
  if (cleanupError !== undefined) throw cleanupError
}

async function analyzeFailingWakeupTables(): Promise<void> {
  await write(`/* analyzeExplainHostnameFailingWakeup */ ANALYZE
    url_hostnames, urls, url_crawl_states, rss_feeds, user_referral_program_links`)
}
