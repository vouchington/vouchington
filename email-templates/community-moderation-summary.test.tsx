import { renderCommunityModerationSummaryEmail } from './index.mts'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import CommunityModerationSummaryEmail from './community-moderation-summary.tsx'
import { omitReactEmailPreviewPadding } from './test-helpers/omit-react-email-preview-padding.mts'

describe('renderCommunityModerationSummaryEmail', () => {
  it('renders the expected subject and snapshots', async () => {
    const result = await renderCommunityModerationSummaryEmail(
      CommunityModerationSummaryEmail.PreviewProps!,
    )

    expect(result.subject).toBe('Community moderation summary for July 9, 2026')
    await expect(omitReactEmailPreviewPadding(result.html)).toMatchFileSnapshot(
      fileURLToPath(new URL('__snapshots__/community-moderation-summary.html', import.meta.url)),
    )
    await expect(result.text).toMatchFileSnapshot(
      fileURLToPath(new URL('__snapshots__/community-moderation-summary.txt', import.meta.url)),
    )
  })

  it('includes moderation counts in both formats', async () => {
    const result = await renderCommunityModerationSummaryEmail({
      userName: 'Jordan',
      generatedForDate: 'July 9, 2026',
      settingsUrl: 'https://voucha.ai/communities/travel-hackers/settings/moderation',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 0,
      countCap: 100,
      communities: [
        {
          communityId: 'travel-hackers',
          name: 'Travel Hackers',
          url: 'https://voucha.ai/communities/travel-hackers/settings/moderation',
          pendingPostReviews: 2,
          pendingApplications: 1,
          pendingReports: 3,
          escalatedItems: 1,
          suspectedBanEvaders: 0,
          newMembers: 7,
          departedMembers: 2,
          netMemberChange: 5,
          totalActiveMembers: 128,
          newDiscussionPosts: 4,
          newReviewPosts: 2,
          newExperiencePosts: 1,
          topDiscussionTitle: 'Best credit card for a Japan trip?',
          topDiscussionReplyCount: 12,
          activeMemberCount: 41,
          activeMemberRate: 0.32,
        },
      ],
    })

    expect(result.html).toContain('Pending reports:')
    expect(result.html).toContain(
      'href="https://voucha.ai/communities/travel-hackers/settings/moderation"',
    )
    expect(result.text).toContain('Pending reports: 3')
  })

  it('caps counts at the cap the collection carried', async () => {
    const community = {
      communityId: 'small-cap',
      name: 'Small Cap',
      url: 'https://voucha.ai/communities/small-cap/settings/moderation',
      pendingPostReviews: 3,
      ...{ pendingApplications: 2, pendingReports: 0, escalatedItems: 0, suspectedBanEvaders: 0 },
      ...{ newMembers: 0, departedMembers: 0, netMemberChange: 0 },
      totalActiveMembers: 1,
      newDiscussionPosts: 0,
      newReviewPosts: 0,
      newExperiencePosts: 0,
      topDiscussionTitle: 'Thread',
      topDiscussionReplyCount: 3,
      activeMemberCount: 1,
      activeMemberRate: 1,
    }
    const result = await renderCommunityModerationSummaryEmail({
      generatedForDate: 'July 9, 2026',
      settingsUrl: 'https://voucha.ai/my/notification-settings',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 0,
      countCap: 3,
      communities: [community],
    })

    expect(result.text).toContain('Pending post reviews: 2+')
    expect(result.text).toContain('2+ replies')
    expect(result.html).toContain('2+')
    expect(result.text).not.toContain('99+')
  })

  it('caps count display and shows member counts and remaining communities when rates are unavailable', async () => {
    const result = await renderCommunityModerationSummaryEmail({
      generatedForDate: 'July 9, 2026',
      settingsUrl: 'https://voucha.ai/my/notification-settings',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 100,
      countCap: 100,
      communities: [
        {
          communityId: 'busy',
          name: 'Busy Community',
          url: 'https://voucha.ai/communities/busy/settings/moderation',
          pendingPostReviews: 100,
          pendingApplications: 1,
          pendingReports: 0,
          escalatedItems: 0,
          suspectedBanEvaders: 0,
          newMembers: 103,
          departedMembers: 102,
          netMemberChange: null,
          totalActiveMembers: 200,
          newDiscussionPosts: 0,
          newReviewPosts: 0,
          newExperiencePosts: 0,
          topDiscussionTitle: 'Busy thread',
          topDiscussionReplyCount: 100,
          activeMemberCount: 100,
          activeMemberRate: null,
        },
      ],
    })

    expect(result.html).toContain('99+')
    expect(result.text).toContain('99+')
    expect(result.text).toContain('Joined: 99+, Departed: 99+')
    expect(result.text).toContain('Active members: 99+')
    expect(result.text).not.toContain('Active members: 99+ (')
    expect(result.text).toContain('And 99+ more communities')
    expect(result.html).toContain('And 99+ more communities')
    expect(result.html).not.toContain('href="https://voucha.ai/posts/review-queue"')

    const oneRemaining = await renderCommunityModerationSummaryEmail({
      generatedForDate: 'July 9, 2026',
      settingsUrl: 'https://voucha.ai/my/notification-settings',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 1,
      countCap: 100,
      communities: [],
    })
    expect(oneRemaining.text).toContain('And 1 more community')
    expect(oneRemaining.html).toContain('And 1 more community')

    const ninetyNineRemaining = await renderCommunityModerationSummaryEmail({
      generatedForDate: 'July 9, 2026',
      settingsUrl: 'https://voucha.ai/my/notification-settings',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 99,
      countCap: 100,
      communities: [],
    })
    expect(ninetyNineRemaining.text).toContain('And 99 more communities')
  })

  it('renders the activity digest fields in a non-English locale', async () => {
    const result = await renderCommunityModerationSummaryEmail({
      userName: 'Amélie',
      generatedForDate: '9 juillet 2026',
      settingsUrl: 'https://voucha.ai/my/notification-settings',
      unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
      physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
      remainingCommunityCount: 0,
      countCap: 100,
      uiLocale: 'fr',
      communities: [
        {
          communityId: 'voyageurs-malins',
          name: 'Voyageurs Malins',
          url: 'https://voucha.ai/communities/voyageurs-malins/settings/moderation',
          pendingPostReviews: 1,
          pendingApplications: 0,
          pendingReports: 0,
          escalatedItems: 0,
          suspectedBanEvaders: 0,
          newMembers: 1,
          departedMembers: 3,
          netMemberChange: -2,
          totalActiveMembers: 50,
          newDiscussionPosts: 3,
          newReviewPosts: 1,
          newExperiencePosts: 0,
          topDiscussionTitle: 'Meilleure carte pour voyager en Asie ?',
          topDiscussionReplyCount: 7,
          activeMemberCount: 10,
          activeMemberRate: 0.2,
        },
      ],
    })

    // React Email's pretty-printer can wrap long interpolated text across lines,
    // so collapse whitespace before asserting on multi-word substrings.
    const normalizedHtml = result.html.replace(/\s+/g, ' ')
    expect(normalizedHtml).toContain('Activité de la communauté')
    expect(normalizedHtml).toContain('Variation des membres')
    expect(normalizedHtml).toContain('-2')
    expect(normalizedHtml).toContain('Total des membres actifs')
    expect(normalizedHtml).toContain('Nouvelles discussions')
    expect(normalizedHtml).toContain('Nouveaux avis')
    expect(normalizedHtml).toContain('Nouvelles données')
    expect(normalizedHtml).toContain('Discussion phare')
    expect(normalizedHtml).toContain('Meilleure carte pour voyager en Asie ?')
    expect(normalizedHtml).toContain('7 réponses')
    expect(normalizedHtml).toContain('Membres actifs')
    expect(result.text).toContain('Variation des membres: -2')
    expect(result.text).toContain(
      'Discussion phare: Meilleure carte pour voyager en Asie ? (7 réponses)',
    )
  })

  it('renders the pluralized top discussion reply count in es and pt locales', async () => {
    const cases = [
      {
        uiLocale: 'es',
        replyCount: 1,
        expected: '1 respuesta',
        memberChangeLabel: 'Cambio de miembros',
      },
      {
        uiLocale: 'pt',
        replyCount: 4,
        expected: '4 respostas',
        memberChangeLabel: 'Variação de membros',
      },
    ] as const

    for (const { uiLocale, replyCount, expected, memberChangeLabel } of cases) {
      const result = await renderCommunityModerationSummaryEmail({
        userName: 'Test',
        generatedForDate: 'July 9, 2026',
        settingsUrl: 'https://voucha.ai/my/notification-settings',
        unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
        physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
        remainingCommunityCount: 0,
        countCap: 100,
        uiLocale,
        communities: [
          {
            communityId: 'test',
            name: 'Test Community',
            url: 'https://voucha.ai/communities/test/settings/moderation',
            pendingPostReviews: 0,
            pendingApplications: 0,
            pendingReports: 0,
            escalatedItems: 0,
            suspectedBanEvaders: 0,
            newMembers: 2,
            departedMembers: 2,
            netMemberChange: 0,
            totalActiveMembers: 10,
            newDiscussionPosts: 0,
            newReviewPosts: 0,
            newExperiencePosts: 0,
            topDiscussionTitle: 'Test discussion',
            topDiscussionReplyCount: replyCount,
            activeMemberCount: 5,
            activeMemberRate: 0.5,
          },
        ],
      })

      expect(result.text).toContain(expected)
      expect(result.text).toContain(`${memberChangeLabel}: 0`)
      expect(result.text).not.toContain(`${memberChangeLabel}: +0`)
      expect(result.html).not.toContain('+0')
    }
  })

  it('falls back to the locale greeting and empty state when no user name is provided', async () => {
    for (const [uiLocale, greeting, empty] of [
      ['es', 'Hola,', 'Ninguna comunidad necesita atención ahora.'],
      ['fr', 'Bonjour,', 'Aucune communauté ne nécessite votre attention'],
      ['pt', 'Olá,', 'Nenhuma comunidade precisa de atenção agora.'],
    ] as const) {
      const result = await renderCommunityModerationSummaryEmail({
        userName: undefined,
        generatedForDate: 'July 9, 2026',
        settingsUrl: 'https://voucha.ai/my/notification-settings',
        unsubscribeUrl: 'https://voucha.ai/my/notification-settings',
        physicalAddress: '123 Placeholder St, Suite 100, San Francisco, CA 94105',
        remainingCommunityCount: 0,
        countCap: 100,
        communities: [],
        uiLocale,
      })

      expect(result.text).toContain(greeting)
      expect(result.html).toContain(empty)
    }
  })
})
