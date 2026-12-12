import claimedSlot from '../../../api-fixtures/v1/responses/web.communities.classifier-slot.claim.json'
import releasedSlot from '../../../api-fixtures/v1/responses/web.communities.classifier-slot.release.json'
import {
  patchedPost,
  storyField,
  storyMutationAt,
  storyTail,
  storyText,
} from './story-mutation-bodies'
import { referralValidation } from './story-mutation-claim'
import { storyMutationPost } from './story-mutation-post-routes'
import { applyListMembership } from './list-membership-fixture'
import { storyTopicDelete, storyTopicPatch } from './story-topic-routes'

export { storyMutationPost }

export function storyMutationPatch(endpoint: string, body: unknown): unknown {
  if (/^\/api\/v1\/posts\/[^/]+$/.test(endpoint)) return patchedPost(endpoint, body)
  if (/^\/api\/v1\/communities\/[^/]+$/.test(endpoint)) {
    return {
      community: { archived_at: storyField(body, 'archive') === true ? storyMutationAt : null },
    }
  }
  if (/^\/api\/v1\/communities\/[^/]+\/automod-settings$/.test(endpoint)) {
    return { community: { automod_action: storyText(body, 'automod_action') || 'record_only' } }
  }
  if (/^\/api\/v1\/communities\/[^/]+\/posts\/[^/]+$/.test(endpoint)) return {}
  if (/^\/api\/v1\/my\/messages\/[^/]+$/.test(endpoint)) {
    return { participant_add_policy: storyText(body, 'participant_add_policy') || 'owner_only' }
  }
  if (/\/agent-prompts\/[^/]+$/.test(endpoint)) {
    return {
      community_agent_prompt: { id: storyTail(endpoint), prompt: storyText(body, 'prompt') },
    }
  }
  if (endpoint.startsWith('/api/v1/hostnames/') || endpoint.includes('/ratings/')) return {}
  if (/^\/api\/v1\/communities\/[^/]+\/reports\/[^/]+$/.test(endpoint)) return {}
  if (/^\/api\/v1\/referral-link-validations\/[^/]+$/.test(endpoint)) {
    return referralValidation(body, endpoint.split('/').pop())
  }
  return storyTopicPatch(endpoint, body)
}

export function storyMutationDelete(endpoint: string): unknown {
  if (endpoint.endsWith('/classifier-slot')) return releasedSlot
  if (endpoint.includes('/mod-notes/')) return { ok: true }
  if (endpoint.includes('/invites/') || endpoint.endsWith('/members')) return {}
  if (/^\/api\/v1\/posts\/[^/]+$/.test(endpoint)) return {}
  if (endpoint.endsWith('/lock') || endpoint.includes('/items/posts/')) {
    applyListMembership(endpoint, false)
    return {}
  }
  if (endpoint.includes('/agent-prompts/') || endpoint.includes('/participants/')) return {}
  if (endpoint.endsWith('/escalation') || endpoint.endsWith('/claim')) return {}
  if (endpoint.startsWith('/api/v1/official-referral-links/')) return {}
  if (endpoint.includes('/link-validations/')) return {}
  if (endpoint.includes('/ratings/')) return {}
  if (endpoint.endsWith('/vote') || endpoint.includes('/bookmarks/')) return {}
  return storyTopicDelete(endpoint)
}

export function storyMutationPut(endpoint: string): unknown {
  if (endpoint.endsWith('/classifier-slot')) return claimedSlot
  if (endpoint.endsWith('/claim')) {
    return {
      claim: {
        id: 'claim-story',
        community_id: 'community-story',
        report_id: null,
        post_id: null,
        claimed_by_id: 'user-story',
        claimed_at: storyMutationAt,
        released_at: null,
      },
      claimed_by_other: false,
    }
  }
  if (endpoint.endsWith('/images')) return { images: [] }
  if (endpoint.endsWith('/vote') || endpoint.includes('/bookmarks/')) return {}
  return undefined
}
