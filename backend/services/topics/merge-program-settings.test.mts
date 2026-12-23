import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { mergeTopicsForTest } from '@voucha/test-helpers/merge-topics'
import type { PrivateUser } from '@services/users/types'
import type { Topic } from '@voucha/types/entities/topic'
import { createTopic } from './create.mts'
import { updateTopic } from './update.mts'
import { getRewardsProgramAttributes, updateRewardsProgramAttributes } from './rewards-programs.mts'
import { getRewardsProgramStatusAttributesCached } from './attributes-cached.mts'
import { updateRewardsProgramStatusAttributes } from './rewards-program-statuses.mts'

describe('merging rewards programs and statuses', () => {
  let administrator: PrivateUser

  beforeAll(async () => {
    administrator = await createTestUser({ administrator: true })
  })

  function create(topicType: Topic['topic_type']) {
    const slug = `merge-${Math.random().toString(36).slice(2, 14)}`
    return createTopic(administrator, WEB_PROVENANCE, { name: slug, slug, topic_type: topicType })
  }

  async function createStatus(program: Topic) {
    const status = await create('rewards_program_status')
    await updateTopic(administrator, status, { rewards_program_id: program.id })
    return { ...status, rewards_program_id: program.id }
  }

  it('keeps the company of a configured program merged into an unedited one', async () => {
    const [company, source, destination] = await Promise.all([
      create('topic'),
      create('rewards_program'),
      create('rewards_program'),
    ])
    await updateRewardsProgramAttributes(administrator, source, { company_topic_id: company.id })

    await mergeTopicsForTest(administrator, source, destination)

    await expect(getRewardsProgramAttributes(destination)).resolves.toMatchObject({
      company_topic_id: company.id,
    })
  })

  it('keeps the company staff set on the destination program', async () => {
    const [sourceCompany, company, source, destination] = await Promise.all([
      create('topic'),
      create('topic'),
      create('rewards_program'),
      create('rewards_program'),
    ])
    await updateRewardsProgramAttributes(administrator, source, {
      company_topic_id: sourceCompany.id,
    })
    await updateRewardsProgramAttributes(administrator, destination, {
      company_topic_id: company.id,
    })

    await mergeTopicsForTest(administrator, source, destination)

    await expect(getRewardsProgramAttributes(destination)).resolves.toMatchObject({
      company_topic_id: company.id,
    })
  })

  it('keeps the tier and lifetime version of a status merged into an unedited one', async () => {
    const program = await create('rewards_program')
    const [lifetime, source, destination] = await Promise.all([
      createStatus(program),
      createStatus(program),
      createStatus(program),
    ])
    await updateRewardsProgramStatusAttributes(administrator, source, {
      lifetime_version_id: lifetime.id,
      order_index: 4,
    })

    await mergeTopicsForTest(administrator, source, destination)

    await expect(getRewardsProgramStatusAttributesCached(destination)).resolves.toEqual({
      lifetime_version_id: lifetime.id,
      order_index: 4,
    })
  })

  it('keeps a lowest tier that staff chose on the destination status', async () => {
    const program = await create('rewards_program')
    const [source, destination] = await Promise.all([createStatus(program), createStatus(program)])
    await updateRewardsProgramStatusAttributes(administrator, source, { order_index: 4 })
    await updateRewardsProgramStatusAttributes(administrator, destination, { order_index: 0 })

    await mergeTopicsForTest(administrator, source, destination)

    await expect(getRewardsProgramStatusAttributesCached(destination)).resolves.toMatchObject({
      order_index: 0,
    })
  })

  it('does not make a status its own lifetime version when merged into that version', async () => {
    const program = await create('rewards_program')
    const [source, lifetime] = await Promise.all([createStatus(program), createStatus(program)])
    await updateRewardsProgramStatusAttributes(administrator, source, {
      lifetime_version_id: lifetime.id,
      order_index: 2,
    })

    await mergeTopicsForTest(administrator, source, lifetime)

    await expect(getRewardsProgramStatusAttributesCached(lifetime)).resolves.toMatchObject({
      lifetime_version_id: null,
    })
  })
})
