import { exclusions, type WriteExclusion } from './mcp-write-exclusions-builder.mts'
import { accountExclusions } from './mcp-write-exclusions-account.mts'
import { adminApiExclusions } from './mcp-write-exclusions-admin-api.mts'
import { copyrightExclusions } from './mcp-write-exclusions-copyright.mts'
import { directStaffExclusions } from './mcp-write-exclusions-staff.mts'
import { mcpProtocolExclusions } from './mcp-write-exclusions-protocol.mts'

export { EXCLUSION_CATEGORIES, type WriteExclusion } from './mcp-write-exclusions-builder.mts'
export { communityOwnerAiExclusions } from './mcp-write-exclusions-community-owner.mts'

// Every explicit exclusion except the community owner rows, which derive from their predicate.
export const writeExclusions: readonly WriteExclusion[] = [
  ...directStaffExclusions,
  ...adminApiExclusions,
  ...mcpProtocolExclusions,
  ...copyrightExclusions,
  ...accountExclusions,
  ...exclusions(
    'recorded-no-tool',
    'Binary uploads require a signed storage PUT. Application clients manage upload state and image attachments.',
    [
      'POST /images/upload-url',
      'POST /images/:id/completions',
      'PUT /posts/:idOrSlug/images',
      'POST /media/upload-url',
      'POST /media/:id/completions',
      'DELETE /media/:id',
    ],
  ),
  ...exclusions(
    'recorded-no-tool',
    'Only administrators in the web evaluation workspace can confirm pairs and apply embedding thresholds.',
    [
      'POST /embedding-calibration/samples',
      'POST /embedding-calibration/labels',
      'POST /embedding-calibration/applied-thresholds',
    ],
  ),
  ...exclusions(
    'recorded-no-tool',
    'Classifier evaluation management is limited to the admin and moderator web workspaces.',
    [
      'POST /evals',
      'PATCH /evals/:setId',
      'DELETE /evals/:setId',
      'POST /evals/:setId/cases',
      'PATCH /evals/:setId/cases/:caseId',
      'DELETE /evals/:setId/cases/:caseId',
      'POST /evals/:setId/runs',
      'POST /evals/:setId/runs/:runId/:promptId/promote',
      'POST /evals/:setId/runs/:runId/:promptId/thresholds',
    ],
  ),
  ...exclusions(
    'recorded-no-tool',
    'Only the first-party series management list issues viewer-specific IDs. MCP has no corresponding list.',
    ['DELETE /my/experience-series/:id/:predicate'],
  ),
  ...exclusions(
    'recorded-no-tool',
    'Atomic replacement is used by the web review editor; MCP retains its individual rating operations.',
    ['PUT /posts/:idOrSlug/ratings'],
  ),
  ...exclusions(
    'recorded-no-tool',
    'Vouching for a link, and its note, is a personal endorsement made on the web. MCP reads vouched links but never vouches.',
    ['POST /my/url-vouches', 'PATCH /my/url-vouches/:id/note'],
  ),
]
