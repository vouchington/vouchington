type PostCounts = { discussions: number; reviews: number; experiences: number }
type TopicMetrics = {
  count?: PostCounts & { latest: number; news: number }
}

/**
 * Prefer experiences when present. Otherwise RSS feeds open on latest, even
 * when empty. Discussions or reviews select posts. With no posts, referral
 * programs and topics linked to one open on referral-links. Other topics
 * use latest, then news when populated, and fall back to posts.
 * Public counts can select a tab that is empty for a particular viewer.
 */
export function getDefaultTopicSubpage(
  metrics: TopicMetrics | undefined,
  topic: { topic_type: string; referral_program_id: string | null },
) {
  const counts = metrics?.count
  if ((counts?.experiences ?? 0) > 0) return 'experiences'
  if (topic.topic_type === 'rss_feed') return 'latest'
  const totalPosts = (counts?.discussions ?? 0) + (counts?.reviews ?? 0)

  if (totalPosts > 0) return 'posts'
  if (topic.topic_type === 'referral_program' || topic.referral_program_id != null)
    return 'referral-links'
  if ((counts?.latest ?? 0) > 0) return 'latest'
  if ((counts?.news ?? 0) > 0) return 'news'
  return 'posts'
}
