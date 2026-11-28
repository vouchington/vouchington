import { collectPlanNodes, type ExplainResult } from '@vouchington/explain-plan'

export function assertCanonicalUrlIdSeek(result: ExplainResult): void {
  const urlNodes = collectPlanNodes(result.plan).filter(node => node['Relation Name'] === 'urls')
  if (urlNodes.length !== 1) {
    throw new Error(
      `${result.name} scanned urls ${urlNodes.length} times; expected 1 indexed seek via idx_urls__id__canonical_url_id`,
    )
  }
  const [node] = urlNodes
  const isCoveringIdSeek =
    node?.['Node Type'] === 'Index Only Scan' &&
    node['Index Name'] === 'idx_urls__id__canonical_url_id' &&
    typeof node['Index Cond'] === 'string' &&
    /\bid\s*=\s*ANY\s*\(/i.test(node['Index Cond']) &&
    typeof node.Filter !== 'string'
  if (!isCoveringIdSeek) {
    throw new Error(
      `${result.name} must seek urls via Index Only Scan on idx_urls__id__canonical_url_id with id = ANY(...) and no residual filter`,
    )
  }
}
