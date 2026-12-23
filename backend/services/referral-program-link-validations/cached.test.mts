import { describe, expect, it, onTestFinished } from 'vitest'
import { beginTransaction, createTestUser } from '@voucha/test-helpers'
import { createReferralProgramFixture } from '@voucha/test-helpers/entities/referral-programs'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { expectValkeyEviction } from '@voucha/test-helpers/valkey-cache-eviction'
import { caches } from '@services/entity-cache/caches'
import { getReferralProgramValidationInfoCached } from '@services/topics/attributes-cached'
import {
  linkValidationToReferralProgram,
  unlinkValidationFromReferralProgram,
} from '@services/topics/referral-programs'
import {
  referralLinkValidationLimitsConfig,
  REFERRAL_LINK_VALIDATION_LIMIT_DEFAULTS,
} from '@services/topics/referral-link-validation-limits'
import type { PrivateUser } from '@services/users/types'
import {
  getReferralLinkValidationCached,
  getReferralLinkValidationRulesCached,
  listReferralLinkValidationsCached,
} from './cached.mts'
import { createAndLinkValidationToReferralProgram } from './create-and-link.mts'
import { listLinkedReferralProgramIds } from './evict.mts'
import { createReferralLinkValidationRule } from './rules/create.mts'
import { deleteReferralLinkValidationRule } from './rules/delete.mts'
import { updateReferralLinkValidationRule } from './rules/update.mts'
import { upsertReferralLinkValidationRule } from './rules/upsert.mts'
import {
  createReferralLinkValidation,
  deleteReferralLinkValidation,
  getReferralLinkValidationBySlug,
  updateReferralLinkValidation,
} from './validations.mts'

let administrator: PrivateUser | undefined
async function admin() {
  administrator ??= await createTestUser({ administrator: true })
  return administrator
}

const seed = async () => createReferralProgramFixture({ createdById: (await admin()).id })

async function primedRules(validationId: string) {
  const read = () => getReferralLinkValidationRulesCached(validationId)
  await primeValkeyCache(caches.referral_link_validations, validationId, read)
  return (await read()).results
}

async function primedInfo(programId: string) {
  const read = () => getReferralProgramValidationInfoCached(programId)
  await primeValkeyCache(caches.topic_attributes, programId, read)
  return read()
}

async function primedSet(validationId: string) {
  const read = () => getReferralLinkValidationCached(validationId)
  await primeValkeyCache(caches.referral_link_validations, validationId, read)
  return read()
}

/** The first page is one entry for every test file, so it is never primed here. */
async function listSlugs() {
  const page = await listReferralLinkValidationsCached({ limit: 100 })
  return page.results.map(validation => validation.slug)
}

const expectListEviction = <T,>(write: () => PromiseLike<T>) =>
  expectValkeyEviction(caches.referral_link_validation_list, 'all', write)

/**
 * Sorts ahead of every other suite's rule sets, so it is on the first page. The rule set that takes
 * the slug is deleted when the test ends, so these do not pile up and push each other off that page.
 */
function firstSlug() {
  const slug = `0000_${crypto.randomUUID().replaceAll('-', '_')}`
  onTestFinished(async () => {
    const created = await getReferralLinkValidationBySlug(slug, { readOnly: false })
    if (created) await deleteReferralLinkValidation(await admin(), created.id)
  })
  return slug
}

function addExample(validationId: string, url: string) {
  return admin().then(user =>
    createReferralLinkValidationRule(user, validationId, {
      hostname: `${crypto.randomUUID()}.localhost`,
      pathname: '/ref/%',
      example_urls: [url],
    }),
  )
}

describe('referral link validation caches', () => {
  it('follows a rule create, update and delete', async () => {
    const { referralProgramId, validationId } = await seed()
    expect(await primedRules(validationId)).toHaveLength(1)
    expect(await primedInfo(referralProgramId)).toBeNull()

    const rule = await addExample(validationId, 'https://example.test/first')
    expect(await primedRules(validationId)).toHaveLength(2)
    expect(await primedInfo(referralProgramId)).toMatchObject({
      example_urls: ['https://example.test/first'],
    })

    await updateReferralLinkValidationRule(await admin(), validationId, rule.id, {
      example_urls: ['https://example.test/second'],
    })
    expect(await primedRules(validationId)).toContainEqual(
      expect.objectContaining({ example_urls: ['https://example.test/second'] }),
    )
    expect(await primedInfo(referralProgramId)).toMatchObject({
      example_urls: ['https://example.test/second'],
    })

    await deleteReferralLinkValidationRule(await admin(), validationId, rule.id)
    expect(await primedRules(validationId)).toHaveLength(1)
    expect(await primedInfo(referralProgramId)).toBeNull()
  })

  it('follows an imported rule', async () => {
    const { referralProgramId, validationId } = await seed()
    expect(await primedRules(validationId)).toHaveLength(1)
    expect(await primedInfo(referralProgramId)).toBeNull()

    await upsertReferralLinkValidationRule(validationId, {
      hostname: 'imported.localhost',
      pathname: '/ref/%',
      example_urls: ['https://example.test/imported'],
    })

    expect(await primedRules(validationId)).toHaveLength(2)
    expect(await primedInfo(referralProgramId)).toMatchObject({
      example_urls: ['https://example.test/imported'],
    })
  })

  it('follows a link and an unlink', async () => {
    const [{ referralProgramId }, other] = [await seed(), await seed()]
    await addExample(other.validationId, 'https://example.test/linked')
    expect(await primedInfo(referralProgramId)).toBeNull()

    await linkValidationToReferralProgram(await admin(), referralProgramId, other.validationId)
    expect(await primedInfo(referralProgramId)).toMatchObject({
      example_urls: ['https://example.test/linked'],
    })

    await unlinkValidationFromReferralProgram(await admin(), referralProgramId, other.validationId)
    expect(await primedInfo(referralProgramId)).toBeNull()
  })

  it('follows a link made with an uppercase program id', async () => {
    const [{ referralProgramId }, other] = [await seed(), await seed()]
    await addExample(other.validationId, 'https://example.test/uppercase-link')
    expect(await primedInfo(referralProgramId)).toBeNull()

    await linkValidationToReferralProgram(
      await admin(),
      referralProgramId.toUpperCase(),
      other.validationId,
    )

    expect(await primedInfo(referralProgramId)).not.toBeNull()
  })

  it('follows an unlink made with an uppercase program id', async () => {
    const [{ referralProgramId }, other] = [await seed(), await seed()]
    await addExample(other.validationId, 'https://example.test/uppercase-unlink')
    await linkValidationToReferralProgram(await admin(), referralProgramId, other.validationId)
    expect(await primedInfo(referralProgramId)).not.toBeNull()

    await unlinkValidationFromReferralProgram(
      await admin(),
      referralProgramId.toUpperCase(),
      other.validationId,
    )

    expect(await primedInfo(referralProgramId)).toBeNull()
  })

  it('follows a new rule set in the first page', async () => {
    const slug = firstSlug()
    expect(await listSlugs()).not.toContain(slug)
    const user = await admin()

    await expectListEviction(() => createReferralLinkValidation(user, { slug }))

    expect(await listSlugs()).toContain(slug)
  })

  it('follows writes that join a caller transaction, after its commit', async () => {
    const [{ referralProgramId }, other] = [await seed(), await seed()]
    await addExample(other.validationId, 'https://example.test/joined')
    const slug = firstSlug()
    expect(await primedInfo(referralProgramId)).toBeNull()
    expect(await listSlugs()).not.toContain(slug)

    await using query = await beginTransaction()
    await linkValidationToReferralProgram(await admin(), referralProgramId, other.validationId, {
      query,
    })
    await createAndLinkValidationToReferralProgram(
      await admin(),
      referralProgramId,
      { slug },
      { query },
    )
    await expectListEviction(() => query.commit())

    expect(await primedInfo(referralProgramId)).toMatchObject({
      example_urls: ['https://example.test/joined'],
    })
    expect(await listSlugs()).toContain(slug)
  })

  it('follows a rule set edit and delete', async () => {
    const { referralProgramId, validationId } = await seed()
    await addExample(validationId, 'https://example.test/edit')
    const slug = firstSlug()
    expect(await primedSet(validationId)).not.toMatchObject({ slug })
    expect(await listSlugs()).not.toContain(slug)
    expect(await primedInfo(referralProgramId)).not.toBeNull()
    const user = await admin()

    await expectListEviction(() =>
      updateReferralLinkValidation(user, validationId, { slug, user_help_text: 'Edited help' }),
    )
    expect(await primedSet(validationId)).toMatchObject({ slug })
    expect(await listSlugs()).toContain(slug)
    expect(await primedInfo(referralProgramId)).toMatchObject({ user_help_text: 'Edited help' })

    await expectListEviction(() => deleteReferralLinkValidation(user, validationId))
    expect(await primedSet(validationId)).toBeNull()
    expect(await primedRules(validationId)).toEqual([])
    expect(await listSlugs()).not.toContain(slug)
    expect(await primedInfo(referralProgramId)).toBeNull()
  })

  it('reads and evicts every program that uses a rule set, a page at a time', async () => {
    overrideDynamicConfigFieldsForTest(referralLinkValidationLimitsConfig, {
      ...REFERRAL_LINK_VALIDATION_LIMIT_DEFAULTS,
      rule_cursor_batch_size: 1,
    })
    const [first, second] = [await seed(), await seed()]
    await linkValidationToReferralProgram(
      await admin(),
      second.referralProgramId,
      first.validationId,
    )

    expect((await listLinkedReferralProgramIds(first.validationId)).toSorted()).toEqual(
      [first.referralProgramId, second.referralProgramId].toSorted(),
    )
    expect(await primedInfo(first.referralProgramId)).toBeNull()
    expect(await primedInfo(second.referralProgramId)).toBeNull()

    await addExample(first.validationId, 'https://example.test/shared')

    expect(await primedInfo(first.referralProgramId)).not.toBeNull()
    expect(await primedInfo(second.referralProgramId)).not.toBeNull()
  })
})
