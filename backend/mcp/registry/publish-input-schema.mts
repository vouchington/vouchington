type JsonSchema = Record<string, unknown>
export type ToolInputJsonSchema = { type: 'object'; [keyword: string]: unknown }

const ROOT_COMBINATORS = ['oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else'] as const

/**
 * The client-facing form of a tool's strict input schema. Model APIs refuse, and clients drop or
 * flatten, a schema with a combinator at its root, and a client that flattens one loses which
 * arguments belong to which option. So `tools/list` publishes one root object and names each
 * alternative's option. It accepts more than the strict schema, which still validates every call.
 */
export function publishInputSchema(name: string, schema: JsonSchema): ToolInputJsonSchema {
  const { oneOf, ...root } = schema
  const unsupported = ROOT_COMBINATORS.filter(keyword => Object.hasOwn(root, keyword))
  if (unsupported.length > 0)
    throw new Error(`${name}: input schema has root ${unsupported.join(', ')}`)
  if (oneOf === undefined) return { ...withoutEmptyDefinitions(root), type: 'object' }
  const branches = oneOf as JsonSchema[]
  if (branches.some(branch => !isClosedObject(branch)))
    throw new Error(`${name}: every root oneOf branch must be a closed object`)
  return {
    ...withoutEmptyDefinitions(root),
    type: 'object',
    ...(branches.every(isOptionEnvelope) ? publishEnvelope(branches) : publishUnion(branches)),
    additionalProperties: false,
  }
}

const propertiesOf = (branch: JsonSchema) => branch['properties'] as Record<string, JsonSchema>
const requiredOf = (branch: JsonSchema) => (branch['required'] ?? []) as string[]

function isClosedObject(branch: JsonSchema): boolean {
  return branch['additionalProperties'] === false && typeof branch['properties'] === 'object'
}

function isOptionEnvelope(branch: JsonSchema): boolean {
  const properties = propertiesOf(branch)
  return (
    Object.keys(properties).length === 2 &&
    Array.isArray(properties['option']?.['enum']) &&
    properties['arguments'] !== undefined
  )
}

// Options that take the same arguments share one alternative, labelled with all their names.
function publishEnvelope(branches: readonly JsonSchema[]): JsonSchema {
  const optionsByArguments = new Map<string, string[]>()
  for (const branch of branches) {
    const properties = propertiesOf(branch)
    const key = JSON.stringify(properties['arguments'])
    const options = properties['option']!['enum'] as string[]
    optionsByArguments.set(key, [...(optionsByArguments.get(key) ?? []), ...options])
  }
  const alternatives = [...optionsByArguments].map(([key, options]) => ({
    title: options.join(' | '),
    ...(JSON.parse(key) as JsonSchema),
  }))
  return {
    properties: {
      option: {
        type: 'string',
        enum: branches.flatMap(branch => propertiesOf(branch)['option']!['enum'] as string[]),
      },
      arguments: alternatives.length === 1 ? alternatives[0]! : { anyOf: alternatives },
    },
    required: ['option', 'arguments'],
  }
}

// Alternatives without the envelope: every field once, required only where all of them require it.
function publishUnion(branches: readonly JsonSchema[]): JsonSchema {
  const names = [...new Set(branches.flatMap(branch => Object.keys(propertiesOf(branch))))]
  const properties = names.map(name => {
    const declared = branches.flatMap(branch => propertiesOf(branch)[name] ?? [])
    const variants = [...new Set(declared.map(schema => JSON.stringify(schema)))].map(
      schema => JSON.parse(schema) as JsonSchema,
    )
    if (variants.length === 1) return [name, variants[0]!] as const
    if (variants.every(variant => typeof variant['const'] === 'string'))
      return [name, { type: 'string', enum: variants.map(variant => variant['const']) }] as const
    return [name, { anyOf: variants }] as const
  })
  return {
    description: `Send exactly one of these field sets: ${branches
      .map(branch => describeFields(branch))
      .join('; or ')}.`,
    properties: Object.fromEntries(properties),
    required: names.filter(name => branches.every(branch => requiredOf(branch).includes(name))),
  }
}

function describeFields(branch: JsonSchema): string {
  const required = requiredOf(branch)
  return Object.entries(propertiesOf(branch))
    .map(([name, schema]) => {
      const value = typeof schema['const'] === 'string' ? `${name}=${schema['const']}` : name
      return required.includes(name) ? value : `${value} (optional)`
    })
    .join(', ')
}

function withoutEmptyDefinitions(root: JsonSchema): JsonSchema {
  const { $defs, ...rest } = root
  return $defs && Object.keys($defs).length > 0 ? root : rest
}
