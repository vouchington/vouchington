import { describe, expect, it } from 'vitest'
import { linkUserText } from './markdown-link.mts'

describe('linkUserText', () => {
  it.each([
    ['Plain title', '[Plain title](https://voucha.ai/x)'],
    ['a](https://evil.example) b', String.raw`[a\](https://evil.example) b](https://voucha.ai/x)`],
    ['[tag] one\ntwo', String.raw`[\[tag\] one two](https://voucha.ai/x)`],
    ['use `a[0]`', String.raw`[use \`a\[0\]\`](https://voucha.ai/x)`],
    [String.raw`ends with \ `, String.raw`[ends with \\ ](https://voucha.ai/x)`],
    ['<https://evil.example>', String.raw`[\<https://evil.example>](https://voucha.ai/x)`],
    [
      'see <https://evil.example> now',
      String.raw`[see \<https://evil.example> now](https://voucha.ai/x)`,
    ],
    [
      '<a href="https://evil.example">x</a>',
      String.raw`[\<a href="https://evil.example">x\</a>](https://voucha.ai/x)`,
    ],
  ])('keeps %j inside its own link', (label, expected) => {
    expect(linkUserText(label, 'https://voucha.ai/x')).toBe(expected)
  })
})
