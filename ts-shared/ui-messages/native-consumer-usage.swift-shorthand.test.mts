import { nativeKeyIdentifier } from '@vouchington/localization-compiler'
import { describe, expect, it } from 'vitest'

import {
  NATIVE_CONSUMER_MANIFEST,
  type NativeConsumerManifestEntry,
} from './native-consumer-manifest.mts'
import { validateNativeConsumerUsage, type NativeProductSource } from './native-consumer-usage.mts'

function entry(
  key: string,
  consumers: NativeConsumerManifestEntry['consumers'],
): NativeConsumerManifestEntry {
  return { key, consumers }
}

function source(path: string, content: string): NativeProductSource {
  return { path, content }
}

describe('native consumer usage of Swift shorthand identifiers', () => {
  it('rejects unknown Swift shorthand keys instead of silently ignoring them', () => {
    expect(() =>
      validateNativeConsumerUsage(
        [],
        [source('swift-clients/ui/Sources/Feature/View.swift', 'Text(localize(.navTypo))')],
      ),
    ).toThrow('unknown swift typed message key "navTypo"')
  })

  it('does not treat unrelated Swift members as typed localization consumers', () => {
    expect(() =>
      validateNativeConsumerUsage(
        [entry('common.cancel', ['swift'])],
        [source('swift-clients/ui/Sources/Feature/View.swift', 'let color = Palette.commonCancel')],
      ),
    ).toThrow('unused swift manifest claim "common.cancel"')
  })

  it.each([
    'let color: Palette = .commonCancel',
    'navigate(.moderationReports)',
    'navigate(.adminReviewQueue)',
    'navigate(.engineeringPostgresql)',
    'show(.imagesUploader)',
  ])('ignores unrelated Swift shorthand enum members in %s', statement => {
    expect(() =>
      validateNativeConsumerUsage(
        [],
        [source('swift-clients/ui/Sources/Feature/View.swift', statement)],
      ),
    ).not.toThrow()
  })

  it.each([
    'let key: UiMessageKey? = .commonCancel',
    'let key: VouchaLocalization.UiMessageKey = .commonCancel',
  ])('accepts normalized Swift message-key type shorthand: %s', declaration => {
    expect(() =>
      validateNativeConsumerUsage(
        [entry('common.cancel', ['swift'])],
        [source('swift-clients/ui/Sources/Feature/View.swift', declaration)],
      ),
    ).not.toThrow()
  })

  it('accepts Swift message wrappers as typed localization consumers', () => {
    expect(() =>
      validateNativeConsumerUsage(
        [entry('common.cancel', ['swift'])],
        [
          source(
            'swift-clients/ui/Sources/Feature/View.swift',
            'let title: UiVerbatimText = .message(.commonCancel)',
          ),
        ],
      ),
    ).not.toThrow()
  })

  it('accepts labeled, explicitly typed and argument Swift message-key consumers', () => {
    expect(() =>
      validateNativeConsumerUsage(
        [
          entry('native.feature.title', ['swift']),
          entry('moderation.modNotes.alreadyDeleted', ['swift']),
          entry('moderation.modlog.title', ['swift']),
          entry('moderation.notices.title', ['swift']),
          entry('moderation.penaltyReviews.title', ['swift']),
          entry('moderation.reinstate.openQueue', ['swift']),
          entry('moderation.rejectPost.authorSeesReason', ['swift']),
          entry('moderation.restrictions.active', ['swift']),
          entry('notifications.kind.follow.byUser', ['swift']),
        ],
        [
          source(
            'swift-clients/ui/Sources/Feature/View.swift',
            [
              'let row = Row(title: .nativeFeatureTitle)',
              'let title: UiMessageKey = .nativeFeatureTitle',
              'render(.notificationsKindFollowByUser, .moderationPenaltyReviewsTitle, .moderationModlogTitle, .moderationNoticesTitle, .moderationReinstateOpenQueue)',
              'render(.moderationModNotesAlreadyDeleted, .moderationRejectPostAuthorSeesReason, .moderationRestrictionsActive)',
            ].join('\n'),
          ),
        ],
      ),
    ).not.toThrow()
  })

  it('matches the shorthand of every claimed Swift key', () => {
    const claimed = NATIVE_CONSUMER_MANIFEST.filter(claim => claim.consumers.includes('swift'))
    expect(claimed).not.toHaveLength(0)
    const references = claimed.map(claim => `render(.${nativeKeyIdentifier(claim.key, 'swift')})`)
    expect(() =>
      validateNativeConsumerUsage(
        claimed.map(claim => entry(claim.key, ['swift'])),
        [source('swift-clients/ui/Sources/Feature/View.swift', references.join('\n'))],
      ),
    ).not.toThrow()
  })
})
