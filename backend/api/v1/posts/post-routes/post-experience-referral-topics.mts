import { getTopicByAnyCachedBatch } from '@services/entity-fetch'

export async function getPostExperienceReferralTopics(report: unknown) {
  const ids = (report as { topic_ids?: string[] } | null)?.topic_ids
  if (!ids?.length) return []
  const topics = await getTopicByAnyCachedBatch(ids)
  return topics.flatMap(topic => {
    if (!topic || (topic.topic_type !== 'referral_program' && !topic.referral_program_id)) return []
    return [
      {
        id: topic.id,
        slug: topic.slug,
        topic_type: topic.topic_type,
        referral_program_id: topic.referral_program_id,
        referral_program_slug: topic.referral_program_slug,
      },
    ]
  })
}
