import {
  approvedPostRequestEligibility,
  lockApprovedPostClassifierInput,
  type ClassifierRunAdapter,
} from '@services/classifier-runs'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/post-classifier'
import { resolvePostClassifierConfiguration } from './configuration.mts'
import { applyPostClassifierEffects, type PostClassifierEffects } from './effects.mts'
import { toResolvedClassifierRun, type PostClassifierConfiguration } from './run-configuration.mts'

export type PostClassifierRunAdapter = ClassifierRunAdapter<
  PostClassifierConfiguration,
  never,
  PostClassifierEffects
>

/**
 * The C5 adapter: how an approved post's current input is read and its configuration resolved, plus
 * how the durable outcomes become the post's topic relations and the classifier's relation votes.
 * The shared classifier-run lifecycle owns receipt, lease, attempts, terminal failure, completion,
 * supersession and sweep.
 */
export function createPostClassifierRunAdapter(): PostClassifierRunAdapter {
  return {
    slug: POST_CLASSIFIER_SYSTEM_USERNAME,
    lockCurrent: lockApprovedPostClassifierInput,
    async resolve(_subject, current, query) {
      const resolved = await resolvePostClassifierConfiguration(current.communityId, {
        query,
      })
      return resolved && toResolvedClassifierRun(resolved)
    },
    requestEligibility: () => approvedPostRequestEligibility(),
    applyEffects: applyPostClassifierEffects,
  }
}
