import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import { createCodedError } from '@vouchington/sentry'
import { INVALID_INPUT, SERVICE_UNAVAILABLE } from '@modules/on-error/error-codes'
import { getMembershipProviderContext } from '@voucha/config/membership-providers'
import sql from 'sql-template-strings'
import { compareMembershipPlans } from './plan-ranking.mts'
import { getDirectMembershipSourceAdmission } from './direct-source-authority.mts'
import {
  assertMatchingPurchaseIntent,
  createMembershipPurchaseIntentFingerprint,
  MembershipPurchaseIneligibleError,
  toPurchaseIntent,
  type MembershipPurchaseIntent,
  type MembershipPurchaseProvider,
  type PurchaseIntentRow,
} from './purchase-intent-launches.mts'
import { insertPurchaseIntent } from './insert-purchase-intent.mts'
import { continueOrCloseOpenCheckout, launchPurchaseIntent } from './purchase-intent-checkout.mts'
import { getPurchasableMembershipPlan, getPurchaseIntent } from './purchase-intent-queries.mts'
import { isMembershipPurchaseEnabled } from './purchase-controls.mts'
import type { MembershipPlanSlug } from './types.mts'
export * from './purchase-intent-launches.mts'

type PurchaseStart = {
  userId: string
  email?: string
  provider: MembershipPurchaseProvider
  productId: string
  idempotencyKey: string
}

export async function getStripePurchaseIntentOwner(options: {
  purchaseIntentId: string
  checkoutId?: string
  environment: 'test' | 'production'
  providerProductId: string
}): Promise<string | null> {
  const { rows } = await write<{ user_id: string }>(sql`/* getStripePurchaseIntentOwner */
    SELECT intent.user_id
    FROM membership_purchase_intents intent
    INNER JOIN membership_provider_products mapping
      ON mapping.id = intent.membership_provider_product_id
    INNER JOIN membership_provider_contexts context
      ON context.id = intent.membership_provider_context_id
    WHERE intent.id = ${options.purchaseIntentId}
      AND intent.user_id IS NOT NULL
      AND (${options.checkoutId ?? null}::text IS NULL OR intent.provider_checkout_id = ${options.checkoutId ?? null})
      AND context.provider = 'stripe'
      AND context.environment = ${options.environment}
      AND mapping.provider_product_id = ${options.providerProductId}
      AND intent.launched_at IS NOT NULL
      AND intent.failed_at IS NULL
      AND intent.expired_at IS NULL
    LIMIT 1`)
  return rows[0]?.user_id ?? null
}

export function createMembershipPurchaseIntent(
  options: PurchaseStart,
): Promise<MembershipPurchaseIntent> {
  return startPurchase(options, true)
}

// Close at most one checkout. A concurrent later choice stands.
async function startPurchase(
  options: PurchaseStart,
  mayReplace: boolean,
): Promise<MembershipPurchaseIntent> {
  const fingerprint = createMembershipPurchaseIntentFingerprint(options.provider, options.productId)
  const existing = await getPurchaseIntent(options.userId, options.idempotencyKey)
  if (existing) {
    assertMatchingPurchaseIntent(existing, fingerprint)
    if (existing.launched_at !== null) {
      assertCheckoutOnSale(existing)
      return toPurchaseIntent(existing, true)
    }
  } else if (!isMembershipPurchaseEnabled(options.provider))
    throw createCodedError(
      503,
      'New purchases for this provider are disabled.',
      SERVICE_UNAVAILABLE,
    )

  const { row, inserted, open } = await reservePurchaseIntent(options, fingerprint)
  if (open) {
    const continued = await continueOrCloseOpenCheckout(row, {
      sameProduct: row.request_fingerprint === fingerprint,
      mayReplace,
      email: options.email,
    })
    if (!continued) return startPurchase(options, false)
    await admitCheckoutResume(row, options.idempotencyKey, fingerprint)
    return continued
  }
  if (row.launched_at !== null) return toPurchaseIntent(row, true)
  return launchPurchaseIntent(row, options.email, !inserted)
}

// Admit a resume conditionally after Stripe answers, outside the network call.
// Return the eligible intent even if a concurrent retry won the child insert. Its
// row may be invisible to this statement's snapshot, but the unique check sees it.
async function admitCheckoutResume(
  row: PurchaseIntentRow,
  key: string,
  fingerprint: string,
): Promise<void> {
  const { rowCount } = await write(sql`/* rememberMembershipCheckoutResume */
    WITH eligible AS (
      SELECT id FROM membership_purchase_intents
      WHERE id = ${row.id} AND user_id = ${row.user_id}
        AND request_fingerprint = ${fingerprint}
        AND launched_at IS NOT NULL AND failed_at IS NULL AND expired_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP
    ), saved AS (
      INSERT INTO membership_purchase_intent_resume_keys (membership_purchase_intent_id, idempotency_key)
      SELECT id, ${key} FROM eligible ORDER BY id ASC NULLS LAST
      ON CONFLICT (idempotency_key, membership_purchase_intent_id) DO NOTHING
    )
    SELECT id FROM eligible`)
  if (!rowCount) throw new MembershipPurchaseIneligibleError(null, row.expires_at)
}

/** Reserves the member's launch window, or returns the Stripe intent that already holds it. */
async function reservePurchaseIntent(
  options: PurchaseStart,
  fingerprint: string,
): Promise<{ row: PurchaseIntentRow; inserted: boolean; open: boolean }> {
  const providerContext = getMembershipProviderContext(options.provider)
  await using query = await beginTransaction()
  const findCandidate = () => getPurchaseIntent(options.userId, options.idempotencyKey, { query })
  let candidate = await findCandidate()
  const insertedRow = candidate
    ? undefined
    : await insertPurchaseIntent(query, options, providerContext, fingerprint)
  // A concurrent start may have won either the key or the launch window.
  if (!candidate && !insertedRow) candidate = await findCandidate()
  const open = candidate && !candidate.matches_key ? candidate : null
  if (open && (options.provider !== 'stripe' || open.provider !== 'stripe'))
    throw new MembershipPurchaseIneligibleError(null, open.expires_at)
  const row = insertedRow ?? candidate
  if (row && !open) assertMatchingPurchaseIntent(row, fingerprint)
  if (row?.request_fingerprint === fingerprint) assertCheckoutOnSale(row)
  const plan =
    open && open.request_fingerprint !== fingerprint
      ? await getPurchasableMembershipPlan(options, providerContext, query)
      : row?.plan
  if (!row || !plan)
    throw createCodedError(
      400,
      'No active provider mapping exists for this product.',
      INVALID_INPUT,
    )
  // A reserved Play intent already owns its admission decision, even before launch is marked.
  const admitted =
    insertedRow || row.provider !== 'google_play'
      ? await admitPurchase(options, plan, row, query)
      : row
  await query.commit()
  return { row: admitted, inserted: insertedRow !== undefined, open: open !== null }
}

// A replacement price can be on sale while the price bound to this checkout is retired.
function assertCheckoutOnSale(row: PurchaseIntentRow): void {
  if (row.provider === 'stripe' && !row.on_sale)
    throw createCodedError(400, 'This checkout is no longer on sale.', INVALID_INPUT)
}

async function admitPurchase(
  options: PurchaseStart,
  plan: MembershipPlanSlug,
  row: PurchaseIntentRow,
  query: QueryExecutor,
): Promise<PurchaseIntentRow> {
  const admission = await getDirectMembershipSourceAdmission(
    options.userId,
    plan,
    options.provider === 'apple_app_store' || options.provider === 'google_play'
      ? { transitionProvider: options.provider }
      : undefined,
    query,
  )
  if (!admission.accepted)
    throw new MembershipPurchaseIneligibleError(admission.currentProvider, admission.eligibleAt)
  const previous = admission.play
  if (!previous) return row
  if (
    previous.applicationId !== row.application_id ||
    previous.environment !== row.environment ||
    previous.productId === row.provider_product_id
  ) {
    throw new MembershipPurchaseIneligibleError('google_play', null)
  }
  const mode = compareMembershipPlans(plan, previous.plan) > 0 ? 'with_time_proration' : 'deferred'
  await query(sql`/* bindPlayReplacement */
    UPDATE membership_purchase_intents
    SET play_previous_product_id = ${previous.productId}, play_replacement_mode = ${mode}
    WHERE id = ${row.id}`)
  return { ...row, previous_product_id: previous.productId, replacement_mode: mode }
}
