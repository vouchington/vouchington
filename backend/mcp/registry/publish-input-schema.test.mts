import { describe, expect, it } from 'vitest'
import { publishInputSchema } from './publish-input-schema.mts'

const closed = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const option = (name: string, args: Record<string, unknown>) =>
  closed({ option: { enum: [name] }, arguments: args })

describe('publishInputSchema', () => {
  it('labels each arguments alternative with the options that take it', () => {
    const byId = { $ref: '#/$defs/S1' }
    const list = closed({ limit: { type: 'integer' } }, [])
    const $defs = { S1: closed({ id: { type: 'string' } }) }

    expect(
      publishInputSchema('read_example', {
        type: 'object',
        oneOf: [option('get', byId), option('list', list), option('votes', byId)],
        $defs,
      }),
    ).toEqual({
      type: 'object',
      properties: {
        option: { type: 'string', enum: ['get', 'list', 'votes'] },
        arguments: {
          anyOf: [
            { title: 'get | votes', ...byId },
            { title: 'list', ...list },
          ],
        },
      },
      required: ['option', 'arguments'],
      additionalProperties: false,
      $defs,
    })
  })

  it('publishes one arguments object when every option takes the same one', () => {
    const args = closed({ id: { type: 'string' } })
    const published = publishInputSchema('set_example', {
      oneOf: [option('read', args), option('unread', args)],
    })
    expect(published['properties']).toEqual({
      option: { type: 'string', enum: ['read', 'unread'] },
      arguments: { title: 'read | unread', ...args },
    })
  })

  it('merges alternatives without the envelope and says which fields go together', () => {
    expect(
      publishInputSchema('add_example', {
        oneOf: [
          closed({ action: { const: 'tag' }, id: { type: 'string' }, tag: { type: 'string' } }),
          closed({ action: { const: 'link' }, id: { type: 'integer' }, note: {} }, [
            'action',
            'id',
          ]),
        ],
      }),
    ).toEqual({
      type: 'object',
      description:
        'Send exactly one of these field sets: action=tag, id, tag; or action=link, id, note (optional).',
      properties: {
        action: { type: 'string', enum: ['tag', 'link'] },
        id: { anyOf: [{ type: 'string' }, { type: 'integer' }] },
        tag: { type: 'string' },
        note: {},
      },
      required: ['action', 'id'],
      additionalProperties: false,
    })
  })

  it('leaves a plain object alone apart from an empty $defs', () => {
    const plain = closed({ id: { type: 'string' } })
    expect(publishInputSchema('get_example', { ...plain, $defs: {} })).toEqual(plain)
  })

  it.each(['anyOf', 'allOf', 'not', 'if', 'then', 'else'])('refuses a root %s', keyword => {
    expect(() => publishInputSchema('bad_example', { type: 'object', [keyword]: {} })).toThrow(
      `bad_example: input schema has root ${keyword}`,
    )
  })

  it('refuses a root alternative that is open or is not an object', () => {
    for (const branch of [{ type: 'string' }, { type: 'object', properties: {} }]) {
      expect(() => publishInputSchema('bad_example', { oneOf: [branch] })).toThrow('closed object')
    }
  })
})
