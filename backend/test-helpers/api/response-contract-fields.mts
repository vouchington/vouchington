// Which fields of a reply no declared contract lists. The two contract formats (the fixture
// manifest and JSON Schema) are read into one shape. A field is declared when any variant declares
// it; missing fields and value types are not checked here.

export type ContractNode = {
  format: 'manifest' | 'json-schema'
  schema: unknown
  definitions: Record<string, unknown>
}

type Shape =
  | { kind: 'any' }
  | { kind: 'object'; properties: Record<string, ContractNode>; extra: ContractNode[] }
  | { kind: 'array'; items: ContractNode[] }

type Schema = Record<string, unknown>

const ANY: Shape = { kind: 'any' }

/** Sorted paths such as `.results[].name` for every field the reply has and no node declares. */
export function findUndeclaredFields(nodes: readonly ContractNode[], value: unknown): string[] {
  const paths = new Set<string>()
  walk(nodes, value, '', paths)
  return [...paths].toSorted()
}

function walk(
  nodes: readonly ContractNode[],
  value: unknown,
  path: string,
  paths: Set<string>,
): void {
  if (value === null || typeof value !== 'object') return
  const shapes = replyShapes(nodes)
  if (shapes.includes(ANY)) return
  if (Array.isArray(value)) {
    const items = shapes.flatMap(shape => (shape.kind === 'array' ? shape.items : []))
    for (const item of value) walk(items, item, `${path}[]`, paths)
    return
  }
  const objects = shapes.filter(shape => shape.kind === 'object')
  for (const [key, child] of Object.entries(value)) {
    const named = objects.flatMap(object =>
      Object.hasOwn(object.properties, key) ? [object.properties[key]!] : [],
    )
    const declared = named.length ? named : objects.flatMap(object => object.extra)
    // A record's keys are data (ids, slugs), so its paths name the record, not the key.
    const childPath = named.length === 0 && declared.length > 0 ? `${path}{*}` : `${path}.${key}`
    if (declared.length === 0) paths.add(childPath)
    else walk(declared, child, childPath, paths)
  }
}

// A manifest placeholder carries no field information. Keep its named siblings
// and typed records, but let the executable schema decide whether extra keys fit.
function replyShapes(nodes: readonly ContractNode[]): Shape[] {
  const json: Shape[] = []
  const manifest: Shape[] = []
  for (const node of nodes) {
    const target = node.format === 'manifest' ? manifest : json
    target.push(...shapesOf(node, new Set()))
  }
  if (!json.length) return manifest
  // For two records, compare their value schemas on the next step. A manifest
  // union there may supply named fields as well as an unknown variant.
  const jsonRecord = json.some(shape => shape.kind === 'object' && shape.extra.length)
  for (const shape of manifest) {
    if (shape.kind === 'any') continue
    if (shape.kind === 'object' && !jsonRecord) {
      shape.extra = shape.extra.filter(child => !shapesOf(child, new Set()).includes(ANY))
    }
    json.push(shape)
  }
  return json
}

// `seen` stops a definition that only refers back to itself through unions.
export function shapesOf(node: ContractNode, seen: Set<unknown>): Shape[] {
  if (seen.has(node.schema)) return []
  seen.add(node.schema)
  return node.format === 'manifest' ? manifestShapes(node, seen) : jsonSchemaShapes(node, seen)
}

function manifestShapes(node: ContractNode, seen: Set<unknown>): Shape[] {
  const schema = node.schema as Schema
  const child = (value: unknown): ContractNode => ({ ...node, schema: value })
  switch (schema.type) {
    case 'unknown':
      return [ANY]
    case 'ref':
      return shapesOf(child(definition(node, schema.name as string)), seen)
    case 'union':
    case 'intersection':
      return (schema.variants as unknown[]).flatMap(variant => shapesOf(child(variant), seen))
    case 'array':
      return [{ kind: 'array', items: [child(schema.items)] }]
    case 'tuple': {
      const rest = schema.rest ? [schema.rest] : []
      return [{ kind: 'array', items: [...(schema.items as unknown[]), ...rest].map(child) }]
    }
    case 'object': {
      const properties = schema.properties as Record<string, { schema: unknown }>
      const extra = schema.additionalProperties
      return [
        {
          kind: 'object',
          properties: Object.fromEntries(
            Object.entries(properties).map(([key, property]) => [key, child(property.schema)]),
          ),
          extra: extra ? [child(extra)] : [],
        },
      ]
    }
    default:
      return []
  }
}

function jsonSchemaShapes(node: ContractNode, seen: Set<unknown>): Shape[] {
  const schema = node.schema as Schema
  const child = (value: unknown): ContractNode => ({ ...node, schema: value })
  if (typeof schema.$ref === 'string') {
    return shapesOf(child(definition(node, schema.$ref.split('/').at(-1)!)), seen)
  }
  const variants = ['anyOf', 'oneOf', 'allOf'].flatMap(key => (schema[key] as unknown[]) ?? [])
  const shapes = variants.flatMap(variant => shapesOf(child(variant), seen))
  const properties = schema.properties as Schema | undefined
  if (schema.type === 'array') {
    shapes.push(schema.items ? { kind: 'array', items: [child(schema.items)] } : ANY)
  } else if (schema.type === 'object' || properties) {
    const extra = schema.additionalProperties ?? !properties
    shapes.push(objectShape(node, properties ?? {}, extra === true ? {} : extra))
  } else if (!schema.type && !('const' in schema) && !schema.enum && variants.length === 0) {
    shapes.push(ANY)
  }
  return shapes
}

function objectShape(node: ContractNode, properties: Schema, extra: unknown): Shape {
  return {
    kind: 'object',
    properties: Object.fromEntries(
      Object.entries(properties).map(([key, value]) => [key, { ...node, schema: value }]),
    ),
    extra: extra ? [{ ...node, schema: extra }] : [],
  }
}

function definition(node: ContractNode, name: string): unknown {
  const schema = node.definitions[name]
  if (!schema) throw new Error(`Unknown response contract schema reference "${name}"`)
  return schema
}
