import { describe, expect, it } from 'vitest'

import { rewriteRelativeArticleLinks } from './relative-links.mts'

describe('rewriteRelativeArticleLinks', () => {
  it('rewrites inline links and keeps the fragment, query, and title', () => {
    expect(
      rewriteRelativeArticleLinks(
        [
          '[Plain](./copyright-and-dmca.md)',
          '[Section](./copyright-and-dmca.md#counter-notice)',
          '[Query](./cookie-policy.md?ref=x)',
          '[Titled](./privacy-policy.md "Privacy")',
          '[Bracketed](<./terms-of-service.md>)',
          '![Image](./how-to-use-vouchington.md)',
        ].join('\n'),
      ),
    ).toBe(
      [
        '[Plain](/article/copyright-and-dmca)',
        '[Section](/article/copyright-and-dmca#counter-notice)',
        '[Query](/article/cookie-policy?ref=x)',
        '[Titled](/article/privacy-policy "Privacy")',
        '[Bracketed](</article/terms-of-service>)',
        '![Image](/article/how-to-use-vouchington)',
      ].join('\n'),
    )
  })

  it('rewrites a link after any number of spaces', () => {
    const spaces = ' '.repeat(50_000)
    expect(rewriteRelativeArticleLinks(`[a](${spaces}./cookie-policy.md)`)).toBe(
      `[a](${spaces}/article/cookie-policy)`,
    )
  })

  it('rewrites links written without the ./ prefix', () => {
    expect(
      rewriteRelativeArticleLinks(
        '[Bare](for-developers.md) and [Section](for-developers.md#keys)',
      ),
    ).toBe('[Bare](/article/for-developers) and [Section](/article/for-developers#keys)')
  })

  it('rewrites link reference definitions, including the last line of the document', () => {
    expect(
      rewriteRelativeArticleLinks(
        [
          'See [the policy][policy] and [terms].',
          '',
          '[policy]: ./privacy-policy.md',
          '[terms]: ./terms-of-service.md',
        ].join('\n'),
      ),
    ).toBe(
      [
        'See [the policy][policy] and [terms].',
        '',
        '[policy]: /article/privacy-policy',
        '[terms]: /article/terms-of-service',
      ].join('\n'),
    )
  })

  it('leaves code and destinations that are not relative article links as written', () => {
    const untouched = [
      'Inline `[code](./not-a-link.md)` stays.',
      '```md',
      '[fenced](./also-not-a-link.md)',
      '```',
      '[External](https://example.com/guide.md)',
      '[Parent](../docs/guide.md)',
      '[Nested](./nested/guide.md)',
      '[Other type](./guide.txt)',
      '[Absolute](/article/guide)',
      '[Anchor](#guide)',
      'Plain text ./guide.md without a link.',
    ].join('\n')

    expect(rewriteRelativeArticleLinks(untouched)).toBe(untouched)
  })

  it.each([
    ['a backtick fence', '```\n[code](./a.md)\n```'],
    ['a tilde fence', '~~~md\n[code](./a.md)\n~~~'],
    ['a list fence', '- ```md\n  [code](./a.md)\n  ```'],
    ['a blockquote fence', '> ```md\n> [code](./a.md)\n> ```'],
    ['a nested quote fence', '> > ~~~md\n> > [code](./a.md)\n> > ~~~'],
    ['a list inside a quote', '> - ~~~md\n>   [code](./a.md)\n>   ~~~'],
    ['a quoted list with a blank line', '> - ~~~md\n>\n>   [code](./a.md)\n>   ~~~'],
    ['a fence with CRLF line endings', '```md\r\n[code](./a.md)\r\n```\r'],
    ['two lists inside a quote', '> - - ~~~md\n>     [code](./a.md)\n>     ~~~'],
    ['an unclosed list fence', '- ```md\n  [code](./a.md)'],
    ['an unclosed blockquote fence', '> ```md\n> [code](./a.md)'],
    ['an indented block', '    [code](./a.md)'],
    ['a fence closed by a longer one', '```md\n[code](./a.md)\n`````'],
    ['an indented block in a quote', '>     [code](./a.md)\n'],
    ['an indented block after a heading', '# Title\n    [code](./a.md)\n'],
  ])('preserves links inside %s and rewrites the following link', (_, code) => {
    expect(rewriteRelativeArticleLinks(`${code}\n[real](./b.md)`)).toBe(
      `${code}\n[real](/article/b)`,
    )
  })

  it.each([
    ['belongs to the list above', '- a\n\n    [real](./b.md)', '- a\n\n    [real](/article/b)'],
    ['is indented past the list', '- a\n\n      [code](./a.md)', '- a\n\n      [code](./a.md)'],
    [
      'follows a paragraph that ended the list',
      '- a\n\ntext\n\n    [code](./a.md)',
      '- a\n\ntext\n\n    [code](./a.md)',
    ],
  ])('reads an indented line that %s', (_, input, expected) => {
    expect(rewriteRelativeArticleLinks(input)).toBe(expected)
  })

  it('does not open a fence when its info string has a backtick', () => {
    expect(rewriteRelativeArticleLinks('```a`b\n[real](./b.md)')).toBe('```a`b\n[real](/article/b)')
  })

  it('rewrites the preceding link and preserves an unclosed fence through end of input', () => {
    expect(rewriteRelativeArticleLinks('[real](./b.md)\n```md\n[code](./a.md)')).toBe(
      '[real](/article/b)\n```md\n[code](./a.md)',
    )
  })

  it('finishes on a quoted fence that opens after many list markers', () => {
    const markdown = `> ${'- '.repeat(60_000)}\`\`\`\n${'>\n'.repeat(120_000)}`
    expect(rewriteRelativeArticleLinks(markdown) === markdown).toBe(true)
  })
})
