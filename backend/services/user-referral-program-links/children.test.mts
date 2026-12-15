import { beforeAll, describe, it, onTestFinished } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { referralLinkCleanupConfig } from './work-limits.mts'
import assert from 'node:assert/strict'
import type { PrivateUser } from '@services/users/types'
import { createReferralProgramFixture, createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createUserReferralLink } from './create.mts'
import { createChildReferralLinks } from './create-child.mts'
import {
  reconcileChildrenForParent,
  softDeleteChildrenForUser,
  softDeleteChildrenOfParent,
} from './children.mts'
import { getUserReferralLink } from './get.mts'
import { getActiveChildUrlIdsForTest } from '@voucha/test-helpers/entities/referral-links'

describe('children', () => {
  let user: PrivateUser
  let referralProgramId: string | null = null
  let testHostname: string | null = null

  beforeAll(async () => {
    user = await createTestUser()
    const randomSuffix = Math.random().toString(36).slice(7)
    testHostname = `children-test-${randomSuffix}.com`

    const fixture = await createReferralProgramFixture({
      createdById: user.id,
      randomSuffix,
      hostname: testHostname,
      pathname: '/refer',
    })
    referralProgramId = fixture.referralProgramId
  })

  async function createParentWithChildren(count: number) {
    const parent = await createUserReferralLink(user, WEB_PROVENANCE, {
      user_id: user.id,
      referral_program_id: referralProgramId!,
      url: `https://${testHostname}/refer?test=parent-${Math.random().toString(36).slice(7)}`,
      label: 'Parent link',
    })

    const children = await createChildReferralLinks(
      user.id,
      WEB_PROVENANCE,
      Array.from({ length: count }, (_, i) => ({
        userId: user.id,
        referralProgramId: referralProgramId!,
        url: `https://${testHostname}/refer?test=child-${parent.id}-${i}`,
        parentLinkId: parent.id,
      })),
    )

    return { parent, children }
  }

  it('createChildReferralLinks persists both child URL associations', async () => {
    const { parent, children } = await createParentWithChildren(2)

    const urlIds = await getActiveChildUrlIdsForTest(parent.id)

    assert.equal(urlIds.length, 2)
    assert.ok(urlIds.includes(children[0]!.url_id))
    assert.ok(urlIds.includes(children[1]!.url_id))
  })

  it('softDeleteChildrenOfParent soft-deletes all children but leaves the parent', async () => {
    const { parent, children } = await createParentWithChildren(2)

    onTestFinished(overrideDynamicConfigFieldsForTest(referralLinkCleanupConfig, { batch_size: 1 }))
    assert.deepEqual(await softDeleteChildrenOfParent(parent.id), [
      referralProgramId,
      referralProgramId,
    ])

    const stillParent = await getUserReferralLink(parent.id)
    assert.ok(stillParent)

    for (const child of children) {
      const deleted = await getUserReferralLink(child.id)
      assert.equal(deleted, null)
    }
  })

  it('returns the programs of the children it deletes, which can differ from the parent’s', async () => {
    const suffix = Math.random().toString(36).slice(7)
    const hostname = `children-other-${suffix}.com`
    const other = await createReferralProgramFixture({
      createdById: user.id,
      randomSuffix: suffix,
      hostname,
      pathname: '/refer',
    })
    const makeParent = async () =>
      createUserReferralLink(user, WEB_PROVENANCE, {
        user_id: user.id,
        referral_program_id: referralProgramId!,
        url: `https://${testHostname}/refer?test=parent-${Math.random().toString(36).slice(7)}`,
        label: 'Parent link',
      })
    const makeChild = async (parentLinkId: string) =>
      (
        await createChildReferralLinks(user.id, WEB_PROVENANCE, [
          {
            userId: user.id,
            referralProgramId: other.referralProgramId,
            url: `https://${hostname}/refer?test=child-${parentLinkId}`,
            parentLinkId,
          },
        ])
      )[0]!

    const reconciled = await makeParent()
    await makeChild(reconciled.id)
    assert.deepEqual(await reconcileChildrenForParent(reconciled.id, []), [other.referralProgramId])
    assert.deepEqual(await reconcileChildrenForParent(reconciled.id, []), [])

    const deleted = await makeParent()
    await makeChild(deleted.id)
    assert.deepEqual(await softDeleteChildrenOfParent(deleted.id), [other.referralProgramId])
  })

  it("softDeleteChildrenForUser soft-deletes all of a user's children across parents", async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(referralLinkCleanupConfig, { batch_size: 1 }))
    const otherUser = await createTestUser()
    const { parent, children: userChildren } = await createParentWithChildren(3)

    const otherParent = await createUserReferralLink(otherUser, WEB_PROVENANCE, {
      user_id: otherUser.id,
      referral_program_id: referralProgramId!,
      url: `https://${testHostname}/refer?test=other-parent-${Math.random().toString(36).slice(7)}`,
    })
    const otherChild = (
      await createChildReferralLinks(otherUser.id, WEB_PROVENANCE, [
        {
          userId: otherUser.id,
          referralProgramId: referralProgramId!,
          url: `https://${testHostname}/refer?test=other-child-${otherParent.id}`,
          parentLinkId: otherParent.id,
        },
      ])
    )[0]!

    await softDeleteChildrenForUser(user.id)

    for (const child of userChildren) {
      assert.equal(await getUserReferralLink(child.id), null)
    }
    assert.ok(await getUserReferralLink(parent.id))

    const untouchedOther = await getUserReferralLink(otherChild.id)
    assert.ok(untouchedOther)
  })

  it('reconcileChildrenForParent soft-deletes children not in keepUrlIds and keeps the rest', async () => {
    const { parent, children } = await createParentWithChildren(3)
    onTestFinished(overrideDynamicConfigFieldsForTest(referralLinkCleanupConfig, { batch_size: 1 }))
    const keepUrlIds = [children[0]!.url_id]

    assert.deepEqual(await reconcileChildrenForParent(parent.id, keepUrlIds), [
      referralProgramId,
      referralProgramId,
    ])

    const kept0 = await getUserReferralLink(children[0]!.id)
    const dropped1 = await getUserReferralLink(children[1]!.id)
    const dropped = await getUserReferralLink(children[2]!.id)

    assert.ok(kept0)
    assert.equal(dropped1, null)
    assert.equal(dropped, null)
  })

  it('reconcileChildrenForParent with an empty keep list soft-deletes all children', async () => {
    const { parent, children } = await createParentWithChildren(2)

    await reconcileChildrenForParent(parent.id, [])

    for (const child of children) {
      const deleted = await getUserReferralLink(child.id)
      assert.equal(deleted, null)
    }

    const stillParent = await getUserReferralLink(parent.id)
    assert.ok(stillParent)
  })
})
