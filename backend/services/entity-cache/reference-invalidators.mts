import { deleteFromCachesInChunks, wrap } from './cache-deletion.mts'
import { caches } from './caches.mts'

/** Evictions for the topic attribute and reference list entries, spread into `invalidate`. */
export const smallReferenceInvalidators = {
  topic_attributes: wrap(async (...topicIds: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.topic_attributes, keys: topicIds }])
  }),
  referral_link_validations: wrap(async (...ruleSetIds: string[]) => {
    await deleteFromCachesInChunks([{ cache: caches.referral_link_validations, keys: ruleSetIds }])
  }),
  referral_link_validation_list: wrap(async () => {
    await deleteFromCachesInChunks([{ cache: caches.referral_link_validation_list, keys: ['all'] }])
  }),
  copyright_jurisdiction_availability: wrap(async () => {
    await deleteFromCachesInChunks([
      { cache: caches.copyright_jurisdiction_availability, keys: ['all'] },
    ])
  }),
}
