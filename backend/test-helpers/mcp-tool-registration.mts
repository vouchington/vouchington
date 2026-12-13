import { ALL_TOOLS } from '../mcp/registry/index.mts'
import type { Tool } from '../services/openai-agents/tool-types.mts'

/** Register fixtures in the registry used by both listing and dispatch. Return the suite cleanup. */
export function registerTestMcpTools(...fixtures: Tool[]): () => void {
  const toolRegistry = ALL_TOOLS as Tool[]
  toolRegistry.push(...fixtures)
  return () => {
    for (const fixture of fixtures) {
      const index = toolRegistry.lastIndexOf(fixture)
      if (index !== -1) toolRegistry.splice(index, 1)
    }
  }
}
