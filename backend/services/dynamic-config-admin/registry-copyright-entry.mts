import {
  COPYRIGHT_CLAIMANT_MISUSE_WINDOW_MAX,
  COPYRIGHT_CLAIMANT_TARGETS_MAX,
  COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
  copyrightConfig,
} from '@services/copyright-notices/config'
import { defineDynamicConfigNamespace } from 'valkyries/dynamic-config'
import { validateCopyrightDsaSorDatabaseFrom } from './registry-copyright-validators.mts'

export const copyrightRegistryEntry = defineDynamicConfigNamespace({
  namespace: 'copyright',
  label: 'Copyright',
  description: 'Copyright notice automation and legal-operations switches.',
  config: copyrightConfig,
  access: { update_roles: ['developer'] },
  validate: validateCopyrightDsaSorDatabaseFrom,
  fields: {
    automaticProvisionalWithholding: {
      description:
        'Withhold the targets of a clear-screened signed-in DMCA notice before a moderator reviews it. Off keeps every notice for a moderator; read the copyright runbook before enabling.',
    },
    automaticProvisionalWithholdingSince: {
      description:
        'Start of the current automatic withholding on-period, managed with the switch. Empty while off.',
    },
    reviewTargetMinutes: {
      description:
        'Minutes a copyright case may wait for a moderator before the review-target sweep sends a Sentry warning. 0 means unset: no review-target page. Missed statutory deadlines page regardless.',
      minValue: 0,
      maxValue: 10_080,
      integer: true,
    },
    evidenceRetentionDeletion: {
      description:
        'Pause or resume the approved copyright case purge after its legal clock and blocker checks. The worker needs evidence-bucket version deletion permission; read the copyright runbook before pausing or resuming.',
    },
    claimantMisuseWindowSize: {
      description: 'Notices inspected per claimant in each separate staff misuse history window.',
      minValue: 1,
      maxValue: COPYRIGHT_CLAIMANT_MISUSE_WINDOW_MAX,
      integer: true,
    },
    staffEmailQueueInspectedRowCap: {
      description:
        'Maximum email intakes inspected per staff queue page. A cap below the page size can return a short page that still has a continuation cursor.',
      minValue: 1,
      maxValue: COPYRIGHT_STAFF_EMAIL_QUEUE_INSPECTED_ROW_MAX,
      integer: true,
    },
    claimantTargetsMax: {
      description:
        'Maximum hosted images one copyright notice form may identify. Lowering it rejects new forms above it; stored forms stay readable.',
      minValue: 1,
      maxValue: COPYRIGHT_CLAIMANT_TARGETS_MAX,
      integer: true,
    },
    staydownMatching: {
      description:
        'Compute perceptual hashes for media a moderator confirmed as infringing and send near-duplicate uploads to staff review. Exact copies of confirmed images always alert staff regardless of this setting. Never blocks, hides or delays an upload or post. Off until the owner decides Vouchington is an online content-sharing service provider; read the copyright runbook before enabling.',
    },
    trustedFlaggerPriority: {
      description:
        'Open the EU trusted-flagger registry and prioritize in-area trusted-flagger notices within their existing urgency tier while an EU jurisdiction approval is active. Off by default; receipt-time matches are recorded even while off.',
    },
    euRedress: {
      description:
        'Accept new DSA complaints, out-of-court dispute settlement referrals and supervised complaints, including emailed guest complaints. Off by default; filings already on record can still be decided. Turn on before approving EU intake, and leave on while an EU case is open.',
    },
    dsaTransparencyReports: {
      description:
        'Allow staff to record and export aggregate DSA copyright transparency figures. Off by default; the report covers all receipt periods without requiring a jurisdiction approval.',
    },
    dsaSorDatabase: {
      description:
        'Submit eligible copyright restriction statements to the public DSA Transparency Database. Off by default; the exemption end date and worker credentials are also required.',
    },
    dsaSorDatabaseFrom: {
      description:
        'First UTC day after the DSA Article 19 exemption. Empty means unset and prevents any public statement submission, even if the switch is on.',
    },
    mcpDecisionTools: {
      description:
        'Expose administrator copyright decision tools through MCP. Off by default; the existing REST staff workflow remains available.',
    },
    automaticWithholdingMinTrustTier: {
      description:
        'Lowest claimant trust tier whose clear-screened notice may be withheld automatically. -1 means unset: every gate must be set before any automatic withholding happens, and an unset gate sends the notice to a moderator.',
      minValue: -1,
      maxValue: 5,
      integer: true,
    },
    automaticWithholdingMinAccountAgeDays: {
      description:
        'Days a claimant account must exist before its clear-screened notice may be withheld automatically. -1 means unset: automatic withholding is refused and the notice goes to a moderator.',
      minValue: -1,
      maxValue: 3650,
      integer: true,
    },
    automaticWithholdingClaimantDailyCap: {
      description:
        'Most notices per claimant in a rolling 24 hours that may be withheld automatically. Notices over the cap go to a moderator and are never dropped. -1 means unset: automatic withholding is refused.',
      minValue: -1,
      maxValue: 10_000,
      integer: true,
    },
    automaticWithholdingPosterDailyCap: {
      description:
        'Most automatic withholdings against one poster in a rolling 24 hours, so one account cannot be taken down by a burst of notices. Notices over the cap go to a moderator and are never dropped. -1 means unset: automatic withholding is refused.',
      minValue: -1,
      maxValue: 10_000,
      integer: true,
    },
  },
})
