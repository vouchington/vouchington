import type { McpResultFixtureCase } from '@voucha/test-helpers/native-mcp-result-cases'
import {
  findSchemaViolation,
  getOptionOutputSchema,
  validateToolArguments,
} from '@vouchington/mcp-server/schema'
import type { Tool } from '@services/openai-agents/tool-types'
import type { McpCatalog } from '@services/mcp-tools/catalog/build-mcp-catalog'

/**
 * Validate generated result cases against the catalog exposed to clients. Arguments use the tool's
 * strict schema instead: the published one accepts some calls the server refuses.
 */
export function buildMcpResultFixtures(
  catalog: McpCatalog,
  tools: readonly Tool[],
  cases: readonly McpResultFixtureCase[],
) {
  const toolsByName = new Map<string, McpCatalog['servers'][number]['tools'][number]['tool']>()
  // The user audience is listed first, so its tools keep precedence over same-named tools elsewhere.
  for (const server of catalog.servers)
    for (const entry of server.tools)
      if (!toolsByName.has(entry.tool.name)) toolsByName.set(entry.tool.name, entry.tool)
  const parametersByName = new Map(
    tools.map(({ schema }) => [schema.name, schema.parameters] as const),
  )
  const seen = new Set<string>()
  for (const fixture of cases) {
    if (seen.has(fixture.id)) throw new Error(`Duplicate MCP result fixture: ${fixture.id}`)
    seen.add(fixture.id)
    const tool = toolsByName.get(fixture.tool)
    if (!tool?.outputSchema)
      throw new Error(`MCP result fixture ${fixture.id} has no cataloged output schema`)
    const inputViolation = validateToolArguments(
      parametersByName.get(fixture.tool)!,
      fixture.arguments,
    )
    if (inputViolation)
      throw new Error(`MCP result fixture ${fixture.id} arguments: ${inputViolation}`)
    const pointer =
      tool['_meta']?.['voucha/optionOutputPointers']?.[fixture.arguments['option'] as string]
    const selected = pointer ? getOptionOutputSchema(tool.outputSchema, pointer) : tool.outputSchema
    const outputViolation =
      findSchemaViolation(selected, fixture.structuredContent) ??
      findSchemaViolation(tool.outputSchema, fixture.structuredContent)
    if (outputViolation)
      throw new Error(`MCP result fixture ${fixture.id} structuredContent: ${outputViolation}`)
  }
  return { version: 1, cases }
}
