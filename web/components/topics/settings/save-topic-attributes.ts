import {
  fetchTopic,
  getTopicTypeAttributes,
  updateTopic,
  updateTopicTypeAttributes,
} from '@/lib/api/client/topics'
import onError from '@/lib/on-error'
import { getTopicTypeSlug, type Topic } from '@/types/topics'
import {
  programReferences,
  resolveTypeAttributeNames,
  type TypeAttributes,
} from './topic-edit-model'

export async function saveTopicAttributes(
  id: string,
  original: Topic,
  currentType: string,
  saved: TypeAttributes | null,
  data: TypeAttributes,
  partialSaveMessage: string,
) {
  const { rewards_program_id, referral_program_id, ...attributes } = data
  let programs: ReturnType<typeof programReferences> | undefined
  let updated = saved
  let programsOnly = false
  try {
    // Program links live on the topic. Save them before a status that may reference them.
    if (rewards_program_id !== undefined || referral_program_id !== undefined) {
      const { topic } = await updateTopic(id, {
        ...(rewards_program_id !== undefined && { rewards_program_id }),
        ...(referral_program_id !== undefined && { referral_program_id }),
      })
      programs = programReferences(topic)
    }
    if (!programs || Object.keys(attributes).length) {
      updated = await updateTopicTypeAttributes<TypeAttributes>(
        id,
        getTopicTypeSlug(currentType),
        attributes,
      )
    }
  } catch (err) {
    onError(err, {
      fallback: programs ? partialSaveMessage : 'Failed to update type attributes',
      useServerMessage: !programs,
      tags: { form: 'admin-topic-attrs' },
    })
    if (!programs) return
    programsOnly = true
  }
  // A single PATCH only returns its own half of the editor.
  if (!programs) {
    const hasProgramFields = ['card', 'referral_program', 'rewards_program_status'].includes(
      currentType,
    )
    const latest = hasProgramFields ? await fetchTopic(id).catch(() => null) : original
    programs = programReferences(latest ?? original)
  } else if (programsOnly || !Object.keys(attributes).length) {
    // A changed program can invalidate the saved lifetime even if the refresh fails.
    // The form keeps any draft replacement separately.
    if (
      currentType === 'rewards_program_status' &&
      programs.rewards_program_id !== original.rewards_program_id
    ) {
      updated = { ...saved, lifetime_version_id: null }
    }
    updated = await getTopicTypeAttributes<TypeAttributes>(id, getTopicTypeSlug(currentType)).catch(
      () => updated,
    )
  }
  const typeAttributes = { ...updated, ...programs }
  const typeAttributeNames = await resolveTypeAttributeNames(
    typeAttributes,
    async topicId => (await fetchTopic(topicId))?.name,
  )
  return { typeAttributes, typeAttributeNames, programsOnly, programs }
}
