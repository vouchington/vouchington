import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import UserVouchFollowContext from '../user-vouch-follow-context'
import type { FollowContextUsers, UserVouchContextResponseBody } from '@/types/api-responses'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { PublicUser } from '@/types/user'

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

const headersMock = vi.fn<() => Promise<{ get: (name: string) => string | null }>>(async () => ({
  get: () => null,
}))

vi.mock(
  import('next/headers'),
  () =>
    ({
      headers: () => headersMock(),
    }) as unknown as typeof import('next/headers'),
)

const sampleUser: PublicUser = {
  account_type: null,
  id: 'user-2',
  username: 'voucher',
  profile_image_id: null,
}

const emptySection: FollowContextUsers = { total: 0, users: [] }

async function renderContext(context: UserVouchContextResponseBody | null) {
  return render(
    <UserVouchFollowContext
      context={context}
      t={await getTranslations()}
    />,
  )
}

describe('UserVouchFollowContext', () => {
  it('returns null when both totals are zero', async () => {
    const { container } = await renderContext({
      positive_by_following: emptySection,
      negative_by_following: emptySection,
      election_vote: null,
    })

    expect(container).toBeEmptyDOMElement()
  })

  it('returns null when context fetch returns null (e.g. 403)', async () => {
    const { container } = await renderContext(null)

    expect(container).toBeEmptyDOMElement()
  })

  it('renders both vouch and disavow sections when populated', async () => {
    await renderContext({
      positive_by_following: { total: 1, users: [sampleUser] },
      negative_by_following: emptySection,
      election_vote: null,
    })

    expect(screen.getByText('From People You Follow')).toBeInTheDocument()
    expect(screen.getByText('Positive signals for this user')).toBeInTheDocument()
    expect(screen.getByText('Negative signals for this user')).toBeInTheDocument()
    expect(screen.getByText('voucher')).toBeInTheDocument()
  })
})
