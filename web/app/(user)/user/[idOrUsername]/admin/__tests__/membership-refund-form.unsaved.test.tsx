import { fireEvent, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  fakeCharge,
  mockToastSuccess,
  onReload,
  resetMembershipRefundFormTest,
} from '@/test-helpers/app/user/membership-refund-form.mock-support'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { MembershipRefundForm } from '../membership-refund-form'

describe('MembershipRefundForm with an unsent note', () => {
  beforeEach(resetMembershipRefundFormTest)

  it('asks until the refund is issued', async () => {
    renderWithSiteLink(
      <MembershipRefundForm
        actorUserId='admin-1'
        charges={[fakeCharge]}
        onReload={onReload}
        userId='user-1'
      />,
    )
    expect(asksThenStays()).toBe(false)
    typeInto(/Note/, 'Duplicate charge')
    expect(asksThenStays()).toBe(true)
    typeInto(/Note/, '')
    expect(asksThenStays()).toBe(false)
    typeInto(/Note/, 'Duplicate charge')
    fireEvent.submit(document.querySelector('form')!)
    await waitFor(() => expect(mockToastSuccess).toHaveBeenCalled())
    expect(asksThenStays()).toBe(false)
  })
})
