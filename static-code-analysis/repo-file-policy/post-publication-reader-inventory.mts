import type { SharedContext } from 'vouchington-tooling/shared-context'
import {
  discoverPublicPostReaders,
  sourceImportsAndComposesAny,
} from './post-publication-reader-inventory-source.mts'
import { composesPublicEligibilityView } from './post-publication-reader-inventory-public-view.mts'
import { isInventory, validateRows } from './post-publication-reader-inventory-validation.mts'
import {
  CANONICAL_BUILDER,
  INVENTORY_PATH,
  type ReaderInventory,
} from './post-publication-reader-inventory-types.mts'

export async function checkPostPublicationReaderInventory(ctx: SharedContext): Promise<string[]> {
  const errors: string[] = []
  if (!ctx.trackedFileSet.has(INVENTORY_PATH)) {
    if (ctx.trackedFileSet.has(CANONICAL_BUILDER)) {
      errors.push(`${INVENTORY_PATH}: missing required post-publication reader inventory`)
    }
    return errors
  }
  const content = ctx.readTrackedFile?.(INVENTORY_PATH)
  if (content === null || content === undefined) {
    errors.push(`${INVENTORY_PATH}: unable to read tracked post-publication reader inventory`)
    return errors
  }

  let inventory: unknown
  try {
    inventory = JSON.parse(content) as unknown
  } catch {
    errors.push(`${INVENTORY_PATH}: invalid JSON`)
    return errors
  }
  if (!isInventory(inventory)) {
    errors.push(`${INVENTORY_PATH}: expected an inventory object with all reader arrays`)
    return errors
  }

  if (inventory.version !== 1) errors.push(`${INVENTORY_PATH}: expected version 1`)
  if (inventory.canonical_builder !== CANONICAL_BUILDER) {
    errors.push(`${INVENTORY_PATH}: canonical_builder must be ${CANONICAL_BUILDER}`)
  }
  const implemented = validateRows(ctx, inventory.implemented, 'implemented')
  const exceptions = validateRows(ctx, inventory.classified_exceptions, 'classified_exceptions')
  errors.push(...implemented.errors, ...exceptions.errors)
  if (!implemented.isValid || !exceptions.isValid) return errors
  errors.push(...validateExceptionOwners(inventory))
  if (inventory.implemented.length === 0)
    errors.push(`${INVENTORY_PATH}: implemented must name at least one direct reader`)

  const classifiedPaths = new Set([
    ...inventory.implemented.map(row => row.path),
    ...inventory.classified_exceptions.map(row => row.path),
  ])
  if (
    classifiedPaths.size !==
    inventory.implemented.length + inventory.classified_exceptions.length
  ) {
    errors.push(`${INVENTORY_PATH}: a reader path may have only one classification`)
  }
  const compositionErrors = await Promise.all(
    inventory.implemented.map(row => validateImplementedComposition(ctx, row)),
  )
  errors.push(...compositionErrors.flat())
  for (const path of await discoverPublicPostReaders(ctx)) {
    if (!classifiedPaths.has(path)) {
      errors.push(`${INVENTORY_PATH}: unclassified public post reader ${path}`)
    }
  }
  return errors
}

function validateExceptionOwners(inventory: ReaderInventory): string[] {
  const errors: string[] = []
  const classified = new Map(
    inventory.classified_exceptions.map(row => [row.path, row.classification]),
  )
  const implemented = new Map(inventory.implemented.map(row => [row.path, row.classification]))
  for (const exception of inventory.classified_exceptions) {
    if (!exception.owner_path || !exception.owner_classification) continue
    if (
      exception.owner_path === CANONICAL_BUILDER &&
      exception.owner_classification === 'canonical-builder'
    ) {
      continue
    }
    if (exception.owner_path === exception.path) {
      errors.push(
        `${INVENTORY_PATH}: classified_exceptions owner must differ from its exception path`,
      )
      continue
    }
    const ownerClassification =
      implemented.get(exception.owner_path) ?? classified.get(exception.owner_path)
    if (!ownerClassification) {
      errors.push(
        `${INVENTORY_PATH}: classified_exceptions owner ${exception.owner_path} is not classified`,
      )
    } else if (ownerClassification !== exception.owner_classification) {
      errors.push(
        `${INVENTORY_PATH}: classified_exceptions owner classification must match ${exception.owner_path}`,
      )
    }
  }
  return errors
}

async function validateImplementedComposition(
  ctx: SharedContext,
  row: ReaderInventory['implemented'][number],
): Promise<string[]> {
  const errors: string[] = []
  const content = ctx.readTrackedFile?.(row.path)
  if (content === null || content === undefined) return errors
  const requiredSymbolGroups = {
    'anonymous-snapshot-sql': [
      'buildDirectPostEligibilityFilter',
      'buildPublicPostEligibilityFilter',
    ],
    'direct-sql': ['buildDirectPostEligibilityFilter', 'buildDirectPostAccessFilter'],
    'mixed-discovery-sql': [
      'buildPublicPostEligibilityFilter',
      'buildViewerPostDiscoveryEligibilityFilter',
    ],
    'public-sql': ['buildPublicPostEligibilityFilter'],
    'public-view': [],
    'viewer-discovery-sql': ['buildViewerPostDiscoveryEligibilityFilter'],
  }[row.classification]
  if (row.classification === 'public-view') {
    const composesEligibilityByPostId = await composesPublicEligibilityView(content)
    if (!composesEligibilityByPostId) {
      errors.push(
        `${INVENTORY_PATH}: implemented ${row.path} must compose view_public_post_eligibility`,
      )
    }
    return errors
  }
  const composesRequiredSymbols =
    row.classification === 'mixed-discovery-sql' || row.classification === 'anonymous-snapshot-sql'
      ? requiredSymbolGroups.every(symbol => sourceImportsAndComposesAny(content, [symbol]))
      : sourceImportsAndComposesAny(content, requiredSymbolGroups)
  if (!composesRequiredSymbols) {
    errors.push(
      `${INVENTORY_PATH}: implemented ${row.path} must compose ${requiredSymbolGroups.join(', ')}`,
    )
  }
  return errors
}
