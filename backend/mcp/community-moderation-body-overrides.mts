import { MODERATION_REPORT_RESOLUTION_STATUSES } from '@services/moderation-reports'
import { COMMUNITY_RESTRICTION_TYPES } from '@services/communities'
import { userReferenceSchema } from './entity-reference-schema.mts'

/** Body fields an option describes itself, in place of the REST operation's schema. */
export const bodyFieldOverrides: Record<
  string,
  { properties: Record<string, unknown>; required?: string[] }
> = {
  ban_user: {
    properties: {
      user_id: userReferenceSchema,
      reason: { type: ['string', 'null'] },
      expires_at: { type: ['string', 'null'] },
    },
    required: ['user_id'],
  },
  activate_restrictions: {
    properties: {
      restriction_types: { type: 'array', items: { enum: COMMUNITY_RESTRICTION_TYPES } },
      reason: { type: ['string', 'null'] },
      expires_at: { type: ['string', 'null'] },
    },
    required: ['restriction_types'],
  },
  set_vacation_digest_preference: {
    properties: {
      should_suppress_community_digests_while_on_vacation: { type: 'boolean' },
    },
    required: ['should_suppress_community_digests_while_on_vacation'],
  },
  moderate_post: {
    properties: {
      review_version: {
        type: 'string',
        description:
          'Required to approve, and for a community moderator to reject; copy from the post or report.',
      },
      private_note: { type: 'string' },
      reason: {
        type: 'string',
        description:
          'Community moderators only; ignored for platform staff. Shown to the author when rejecting a waiting post that automod did not hold and platform clearance did not reject.',
      },
      reason_code: { type: 'string' },
      status: { enum: ['approved', 'rejected', 'unpublished', 'restored'] },
    },
    required: ['status'],
  },
  issue_warning: {
    properties: {
      reportId: {
        type: ['string', 'null'],
        format: 'uuid',
        description: 'Send exactly one of reportId or userId.',
      },
    },
  },
  resolve_report: {
    properties: { status: { enum: MODERATION_REPORT_RESOLUTION_STATUSES } },
    required: ['status'],
  },
}
