import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { loadWorkflowInventory } from './workflow-inventory.mts'
import { checkWorkflowCheckoutPolicy } from './check-workflow-checkout-policy.mts'
import { checkWorkflowValkeyPolicy } from './check-workflow-valkey-policy.mts'

async function writeFixture(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), 'workflow-service-policy-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  for (const [path, source] of Object.entries(files)) {
    const target = join(root, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, source)
  }
  return { root, paths: Object.keys(files).filter(path => path.startsWith('.github/')) }
}

const checkoutEnv = `env:
  GIT_HTTP_LOW_SPEED_LIMIT: '1000'
  GIT_HTTP_LOW_SPEED_TIME: '15'
`
const checkoutPath = '.github/workflows/checks.yml'
const checkoutAction = `actions/checkout@${'a'.repeat(40)}`
const initialCheckout = `      - uses: ${checkoutAction}
        id: checkout
        continue-on-error: true
        timeout-minutes: 2
        with:
          persist-credentials: false
`
const retryCheckout = `      - uses: ${checkoutAction}
        if: steps.checkout.outcome != 'success'
        timeout-minutes: 2
        with:
          persist-credentials: false
`

async function checkoutViolations(steps: string) {
  const { root, paths } = await writeFixture({
    [checkoutPath]: `${checkoutEnv}jobs:
  tests:
    steps:
${steps}`,
    '.github/workflows/publish-backend-images.yml': `${checkoutEnv}jobs:
  publish:
    steps:
      - uses: ${checkoutAction}
`,
    '.github/workflows/ghcr-cleanup.yml': `${checkoutEnv}jobs:
  cleanup:
    steps:
      - uses: ${checkoutAction}
        with:
          fetch-depth: 0
          filter: 'tree:0'
          persist-credentials: false
`,
    '.github/actions/test/action.yml': `runs:
  using: composite
  steps:
${`    - uses: ${checkoutAction}\n`.repeat(31)}`,
  })
  return checkWorkflowCheckoutPolicy(
    root,
    loadWorkflowInventory(root, paths),
    paths.filter(path => path.startsWith('.github/actions/')),
  )
}

describe('checkout workflow policy', () => {
  it('reuses tracked workflows and checks nested YAML and actions only for checkout', async () => {
    const action = '.github/actions/example/action.yaml'
    const nested = '.github/workflows/example/helper.yml'
    const source = `jobs:
  test:
    steps:
      - uses: ${checkoutAction}
        with: { fetch-depth: 0 }
`
    const { root } = await writeFixture({
      [checkoutPath]: source,
      [nested]: source,
      [action]: `runs:
  using: composite
  steps:
    - uses: ${checkoutAction}
      with: { fetch-depth: 0 }
`,
      '.github/workflows/untracked.yml': '[',
    })
    const inventory = loadWorkflowInventory(root, [checkoutPath, nested])
    expect(inventory.paths).toEqual([checkoutPath])
    expect(inventory.sources).toEqual({ [checkoutPath]: source })
    await writeFile(join(root, checkoutPath), '[')
    expect(checkWorkflowCheckoutPolicy(root, inventory, [action])).toEqual([
      `${action} must use a shallow checkout`,
      `${checkoutPath} must set GIT_HTTP_LOW_SPEED_LIMIT=1000 and GIT_HTTP_LOW_SPEED_TIME=15`,
      `${checkoutPath} must use a shallow checkout`,
      `${checkoutPath}#test must retry checkout step 1 once on failure`,
      `${nested} must use a shallow checkout`,
      `${nested}#test must retry checkout step 1 once on failure`,
      'Expected more than 30 tracked checkout steps',
      '.github/workflows/ghcr-cleanup.yml must check out the full main history',
    ])
  })

  it('accepts a matching retry and a checkout in an exempt workflow', async () => {
    expect(await checkoutViolations(initialCheckout + retryCheckout)).toEqual([])
  })

  it('rejects a retry that disables the workflow transfer limit', async () => {
    const steps = `${initialCheckout}${retryCheckout}        env: { GIT_HTTP_LOW_SPEED_LIMIT: '0' }
`
    expect(await checkoutViolations(steps)).toEqual([
      `${checkoutPath} must set GIT_HTTP_LOW_SPEED_LIMIT=1000 and GIT_HTTP_LOW_SPEED_TIME=15`,
    ])
  })

  it('rejects a checkout with its retry removed', async () => {
    expect(await checkoutViolations(initialCheckout)).toEqual([
      `${checkoutPath}#tests must retry checkout step 1 once on failure`,
    ])
  })
})

const valkeyRepository = 'ghcr.io/vouchington/dependency-valkey'
const valkeyDigest = 'b'.repeat(64)
const sharedImage = `${valkeyRepository}:9.1.0@sha256:${valkeyDigest}`
const candidatePath = '.github/workflows/extra.yml'

function valkeyWorkflow(image: string, ports = '[6379]'): string {
  return `jobs:
  tests:
    services:
      valkey:
        ${image}
        ports: ${ports}
        options: >-
          --log-driver none
          --health-cmd "valkey-cli ping"
          --tmpfs /data:rw,size=64m
    steps:
      - uses: ./.github/actions/configure-valkey
      - uses: ./.github/actions/valkey-info
        if: failure()
        with:
          container: \${{ job.services.valkey.id }}
`
}

async function valkeyViolations(candidate: string) {
  const { root, paths } = await writeFixture({
    '.github/workflows/backend.yml': valkeyWorkflow(`image: ${sharedImage}`),
    '.github/workflows/web.yml': valkeyWorkflow(`image: "${sharedImage}"`),
    [candidatePath]: candidate,
    'dev/initialize': `local image_ref=${sharedImage}\n`,
  })
  return checkWorkflowValkeyPolicy(root, loadWorkflowInventory(root, paths))
}

describe('Valkey workflow policy', () => {
  it('accepts a shared literal service pin', async () => {
    expect(await valkeyViolations(valkeyWorkflow(`image: '${sharedImage}'`))).toEqual([])
  })

  it.each([
    ['matching', sharedImage, []],
    [
      'stale',
      `${valkeyRepository}:9.1.0@sha256:${'c'.repeat(64)}`,
      [`${candidatePath}#smoke must use the shared digest-pinned Valkey image`],
    ],
  ])('checks a pull-only service with a %s pin', async (_name, image, expected) => {
    const candidate = `jobs:
  smoke:
    services:
      valkey-image:
        image: ${image}
    steps:
      - run: ./dev/initialize backend
`
    expect(await valkeyViolations(candidate)).toEqual(expected)
  })

  it.each([
    ['a different digest', `image: ${valkeyRepository}:9.1.0@sha256:${'c'.repeat(64)}`],
    ['a digest without a tag', `image: ${valkeyRepository}@sha256:${valkeyDigest}`],
    ['an expression', 'image: ${{ vars.VALKEY_IMAGE }}'],
    ['an absent image', ''],
  ])('rejects %s while the other workflows use the shared pin', async (_name, image) => {
    expect(await valkeyViolations(valkeyWorkflow(image))).toEqual([
      `${candidatePath}#tests must use the shared digest-pinned Valkey image`,
    ])
  })

  const onBudgetShard = (image: string) =>
    `\${{ needs.prep.outputs.budget-shard == matrix.shard && '${image}' || '' }}`

  it.each([
    ['the shared pin', onBudgetShard(sharedImage), []],
    [
      'a different digest',
      onBudgetShard(`${valkeyRepository}:9.1.0@sha256:${'c'.repeat(64)}`),
      [`${candidatePath}#tests must use the shared digest-pinned Valkey image on the budget shard`],
    ],
  ])('checks the private platform-stats service against %s', async (_name, image, expected) => {
    const candidate = valkeyWorkflow(`image: ${sharedImage}`).replace(
      '      valkey:\n',
      `      platform-stats-valkey:\n        image: "${image}"\n      valkey:\n`,
    )
    expect(await valkeyViolations(candidate)).toEqual(expected)
  })

  it('rejects a service with a fixed host port', async () => {
    expect(
      await valkeyViolations(valkeyWorkflow(`image: ${sharedImage}`, '["6379:6379"]')),
    ).toEqual([`${candidatePath}#tests must publish Valkey on a dynamically assigned host port`])
  })

  it('rejects a Valkey service without its health check', async () => {
    const candidate = valkeyWorkflow(`image: ${sharedImage}`).replace(
      '          --health-cmd "valkey-cli ping"\n',
      '',
    )
    expect(await valkeyViolations(candidate)).toEqual([
      `${candidatePath}#tests Valkey service needs --health-cmd "valkey-cli ping"`,
    ])
  })
})
