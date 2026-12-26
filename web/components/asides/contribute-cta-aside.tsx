import Link from 'next/link'
import type { MessageKey } from '@ts-shared/ui-messages'
import { Card } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getContributionTimeMs } from '@/components/posts/contribution-status'
import { getMyContributionStatus } from '@/lib/api/server'
import {
  getContributionWait,
  getContributionWaitSentence,
} from '@/lib/api/contribution-limit-message'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { ContributionLimitAction } from '@/types/api-responses/urls-onboarding-and-trends'

/**
 * `showWaits` is for the create pages. It makes one status read per action, and React `cache`
 * shares a read the page already made. Elsewhere the aside stays a plain list of links and
 * makes no status calls.
 */
export async function ContributeCtaAside({ showWaits = false }: { showWaits?: boolean }) {
  const [t, user] = await Promise.all([getTranslations(), getCurrentUser()])
  if (!user) return null
  /* c8 ignore next -- icon aliases are covered by Vitest; selected browser coverage does not visit this aside */
  const contributionLinks: Array<{
    href: string
    action: ContributionLimitAction
    label: MessageKey
    description: MessageKey
    icon: (typeof EntityActionIcons)[keyof typeof EntityActionIcons]
  }> = [
    {
      href: '/reviews/create',
      action: 'review',
      label: 'extracted.asides.contributeCtaAside.writeAReview_136286bc',
      description: 'extracted.asides.contributeCtaAside.rateAProductOrService_b2b2c0ca',
      icon: EntityActionIcons.writeReview,
    },
    {
      href: '/discussions/create',
      action: 'discussion',
      label: 'extracted.asides.contributeCtaAside.startADiscussion_7373febf',
      description: 'extracted.asides.contributeCtaAside.askQuestionsOrShareThoughts_6f0a9e9f',
      icon: EntityActionIcons.startDiscussion,
    },
    {
      href: '/experiences/create',
      action: 'experience',
      label: 'extracted.asides.contributeCtaAside.addAExperience_9ef13d31',
      description: 'extracted.asides.contributeCtaAside.shareASpecificFactOrMetric_1684a6e7',
      icon: EntityActionIcons.shareExperience,
    },
  ]
  const locale = await getResolvedUiLocale()
  // The server computes each wait; the aside only renders it.
  const statuses = await Promise.all(
    contributionLinks.map(({ action }) =>
      showWaits ? getMyContributionStatus({ action }).catch(() => null) : Promise.resolve(null),
    ),
  )
  const nowMs = getContributionTimeMs()

  return (
    <Card className='p-4'>
      <h2 className='mb-3 text-sm font-semibold'>
        {t('extracted.asides.contributeCtaAside.shareYourExperience_7afc4ab5')}
      </h2>
      <ul className='space-y-1'>
        {contributionLinks.map(({ href, label, description, icon: Icon }, index) => {
          const wait = getContributionWait(statuses[index], nowMs)
          return (
            <li key={href}>
              <Button
                data-pw='contribute-cta-aside-item'
                asChild
                variant='ghost'
                className='h-auto w-full justify-start px-2 py-2'
              >
                <Link
                  href={href}
                  prefetch={false}
                >
                  <Icon
                    data-icon='inline-start'
                    className='text-primary'
                  />
                  <div className='text-left'>
                    <p className='text-sm font-medium'>{t(label)}</p>
                    <p className='text-xs text-muted-foreground'>{t(description)}</p>
                  </div>
                </Link>
              </Button>
              {wait && (
                <p className='px-2 text-xs text-muted-foreground'>
                  {getContributionWaitSentence(t, locale, wait)}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
