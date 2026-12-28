import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CopyrightRepeatInfringerAccountRecord } from '@/lib/api/client/copyright-repeat-infringer'
import { RepeatInfringerAccount } from '../copyright-repeat-infringer-account'

function makeAccount(
  overrides: Partial<CopyrightRepeatInfringerAccountRecord> = {},
): CopyrightRepeatInfringerAccountRecord {
  return {
    account_user_id: 'account-1',
    account_username: 'photo-author',
    account_is_deleted: false,
    incident_id: 'incident-1',
    is_operative: true,
    open_review_id: null,
    termination_in_effect: false,
    ...overrides,
  }
}

function renderAccount(account: CopyrightRepeatInfringerAccountRecord) {
  return render(
    <RepeatInfringerAccount
      account={account}
      canAdminister={false}
      canSubmit
      pending={false}
      rationale='Reviewed.'
      submit={vi.fn<VitestLooseMock>()}
    />,
  )
}

describe('RepeatInfringerAccount actor labels', () => {
  it('renders named account with @ prefix', () => {
    renderAccount(makeAccount())
    expect(screen.getByText('Account @photo-author')).toBeInTheDocument()
  })

  it('renders Unnamed user for an unnamed active account', () => {
    renderAccount(makeAccount({ account_username: null, account_is_deleted: false }))
    expect(screen.getByText('Account Unnamed user')).toBeInTheDocument()
    expect(screen.queryByText(/Deleted user/)).not.toBeInTheDocument()
  })

  it('renders Deleted user for a soft-deleted account', () => {
    renderAccount(makeAccount({ account_username: null, account_is_deleted: true }))
    expect(screen.getByText('Account Deleted user')).toBeInTheDocument()
    expect(screen.queryByText(/Unnamed user/)).not.toBeInTheDocument()
  })
})
