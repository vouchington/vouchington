import { accountAndFeedsEndpointRegistry } from './non-web-account-and-feeds-registry'
import { authAndFediverseEndpointRegistry } from './non-web-auth-and-fediverse-registry'
import { contentAndProfilesEndpointRegistry } from './non-web-content-and-profiles-registry'
import { personalEvalEndpoints } from './personal-eval-registry'
import { calibrationEndpoints } from './calibration-registry'
import { classifierThresholdEndpointRegistry } from './classifier-threshold-registry'
import { communityEndpointRegistry } from './community-registry'
import { copyrightDsaEndpointRegistry } from './copyright-dsa-registry'
import { engineeringEndpointRegistry } from './engineering-registry'
import { entityProvenanceEndpointRegistry } from './entity-provenance-registry'
import { nonWebClientEndpointRegistry } from './non-web-registry'
import { moderationEndpointRegistry } from './moderation-registry'
import { resourceEndpointRegistry } from './resource-registry'
import { mergeEndpointRegistries } from './endpoint-registry'
import { nativeChatEndpointRegistry } from './native-chat-registry'
import { nativeModerationExportEndpointRegistry } from './native-moderation-export-registry'
import { applicationQuestionRegistry } from './application-question-registry'
import { browsingContractEndpointRegistry } from './browsing-contract-registry'
import { rssContractEndpointRegistry } from './rss-contract-registry'
import { stripeReviewEndpoints } from './stripe-review-registry'
import { nativeReAuthEndpointRegistry } from './native-reauth-registry'

export const nonWebEndpointRegistry = mergeEndpointRegistries(
  authAndFediverseEndpointRegistry,
  nativeReAuthEndpointRegistry,
  stripeReviewEndpoints,
  accountAndFeedsEndpointRegistry,
  contentAndProfilesEndpointRegistry,
  nonWebClientEndpointRegistry,
  personalEvalEndpoints,
  calibrationEndpoints,
  classifierThresholdEndpointRegistry,
  communityEndpointRegistry,
  copyrightDsaEndpointRegistry,
  engineeringEndpointRegistry,
  entityProvenanceEndpointRegistry,
  moderationEndpointRegistry,
  resourceEndpointRegistry,
  nativeChatEndpointRegistry,
  nativeModerationExportEndpointRegistry,
  applicationQuestionRegistry,
  browsingContractEndpointRegistry,
  rssContractEndpointRegistry,
)
