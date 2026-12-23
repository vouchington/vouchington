import type { ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from '@/lib/i18n/use-translations'

const AGENT_PAGE = '/copyright/designated-agent'

/**
 * Whether Vouchington has published a designated agent. None is published yet, so the notice form is the
 * only route claimants are pointed to and nobody is sent to email. Set this when the registration
 * and contact details are published on the designated-agent page.
 */
const DESIGNATED_AGENT_PUBLISHED = false

type AgentPublishedProps = { agentPublished?: boolean }

function DesignatedAgentLink({ children }: { children: ReactNode }) {
  return (
    <Link
      className='underline'
      href={AGENT_PAGE}
    >
      {children}
    </Link>
  )
}

/**
 * The route for a claimant who cannot open the image. It reads the same for every case, so it never
 * says why the claimant cannot open the image.
 */
export function CopyrightDesignatedAgentHint({
  agentPublished = DESIGNATED_AGENT_PUBLISHED,
}: AgentPublishedProps) {
  const t = useTranslations()
  return (
    <p
      data-pw='copyright-designated-agent-hint'
      className='text-sm text-muted-foreground'
    >
      {agentPublished ? (
        <>
          {t('copyright.designatedAgentHint.publishedBefore')}{' '}
          <DesignatedAgentLink>
            {t('copyright.designatedAgentHint.publishedLink')}
          </DesignatedAgentLink>{' '}
          {t('copyright.designatedAgentHint.publishedAfter')}
        </>
      ) : (
        <>
          {t('copyright.designatedAgentHint.unpublishedBefore')}{' '}
          <DesignatedAgentLink>
            {t('copyright.designatedAgentHint.unpublishedLink')}
          </DesignatedAgentLink>{' '}
          {t('copyright.designatedAgentHint.unpublishedAfter')}
        </>
      )}
    </p>
  )
}
