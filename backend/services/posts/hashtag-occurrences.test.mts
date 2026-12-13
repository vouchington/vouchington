import { describe, expect, it } from 'vitest'
import { getPostHashtagOccurrences } from './hashtag-occurrences.mts'

describe('getPostHashtagOccurrences', () => {
  it('ends a hashtag at the closing emphasis delimiter', async () => {
    expect(await getPostHashtagOccurrences({ markdown: '**#travel**-related tips' })).toEqual([
      { key: 'travel', authored: '#travel', source: 'markdown' },
    ])
  })

  it('ignores a hash in an email autolink', async () => {
    expect(await getPostHashtagOccurrences({ markdown: '<#support@example.test>' })).toEqual([])
  })

  it('excludes trailing punctuation from a hashtag token', async () => {
    expect(
      await getPostHashtagOccurrences({ markdown: '#Credit.Cards_, #caf\u00e9, #banks!' }),
    ).toEqual([
      { key: 'credit-cards', authored: '#Credit.Cards', source: 'markdown' },
      { key: 'banks', authored: '#banks', source: 'markdown' },
    ])
  })

  it('keeps hashtags in Markdown link labels while excluding URL fragments', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown:
          '[Browse #Credit.Cards](https://example.test/#ignored) https://example.test/#also-ignored',
      }),
    ).toEqual([{ key: 'credit-cards', authored: '#Credit.Cards', source: 'markdown' }])
  })

  it('excludes URL fragments from post titles', async () => {
    expect(
      await getPostHashtagOccurrences({
        title: 'Read https://example.test/#ignored and www.example.test/#also-ignored #visible',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'title' }])
  })

  it('does not extract fragments from bare URLs with balanced parentheses', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown:
          'https://en.wikipedia.org/wiki/Foo_(bar)#History https://en.wikipedia.org/wiki/Foo_(bar_(baz))#Nested #visible',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })
  it('decodes Markdown character references in visible hashtag text', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: '&num;travel &#35;food #credit&#45;cards',
      }),
    ).toEqual([
      { key: 'travel', authored: '#travel', source: 'markdown' },
      { key: 'food', authored: '#food', source: 'markdown' },
      { key: 'credit-cards', authored: '#credit-cards', source: 'markdown' },
    ])
  })

  it('does not decode escaped references or categorize encoded URL fragments', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: String.raw`\&num;literal /docs&num;fragment https://example.test/&num;remote #visible`,
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('keeps hashtags inside Markdown-like title syntax', async () => {
    expect(
      await getPostHashtagOccurrences({
        title: 'Discuss `#travel`, ![#images](image.png), and [#guides](/guides)',
      }),
    ).toEqual([
      { key: 'travel', authored: '#travel', source: 'title' },
      { key: 'images', authored: '#images', source: 'title' },
      { key: 'guides', authored: '#guides', source: 'title' },
    ])
  })

  it('does not extract hashtags from image alt text', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: '![#not-a-category](https://example.com/image.jpg)',
      }),
    ).toEqual([])
  })

  it('does not extract hashtags from image destinations with balanced parentheses or fragments', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown:
          '![#hidden-alt](https://example.test/images/(nested)/photo.png#hidden-fragment) #visible',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract hashtags from reference image alt text', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: '![#hidden][image]\n\n[image]: https://example.test/image.png #visible',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract fragments or titles from valid link-reference definitions', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          '#before',
          '',
          '[guide]: https://example.test/docs/(v2)#hidden "Guide to #hidden-title"',
          "[image]: <https://example.test/image.png#hidden-image>\n  'Image #hidden-caption'",
          '',
          '#after',
        ].join('\n'),
      }),
    ).toEqual([
      { key: 'before', authored: '#before', source: 'markdown' },
      { key: 'after', authored: '#after', source: 'markdown' },
    ])
  })

  it('does not extract definition labels or blockquoted definitions', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          '[#hidden-label]: https://example.test/#hidden-fragment',
          '> [#hidden-quote]: <#hidden-destination>',
          '> > [nested]: /docs/#hidden-nested',
          '#visible',
        ].join('\n'),
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('extracts link labels but not balanced link destination fragments', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: '[#visible](https://example.test/img_(v2)#hidden)',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract linked image alt text', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: '[![#hidden](image.png)](https://example.test) #visible',
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('does not extract fragments from schemeless or relative URLs', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: 'www.example.test/#pricing /docs/#install #real-category',
      }),
    ).toEqual([{ key: 'real-category', authored: '#real-category', source: 'markdown' }])
  })

  it('does not extract hashtags from indented code blocks', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: ['#visible', '', '    #hidden-spaces', '\t#hidden-tab', '  #also-visible'].join(
          '\n',
        ),
      }),
    ).toEqual([
      { key: 'visible', authored: '#visible', source: 'markdown' },
      { key: 'also-visible', authored: '#also-visible', source: 'markdown' },
    ])
  })

  it('keeps hashtags in indented paragraph and list continuations', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: [
          'A paragraph that continues',
          '    with #paragraph-continuation.',
          '',
          '- A list item',
          '',
          '    with #list-continuation.',
        ].join('\n'),
      }),
    ).toEqual([
      { key: 'paragraph-continuation', authored: '#paragraph-continuation', source: 'markdown' },
      { key: 'list-continuation', authored: '#list-continuation', source: 'markdown' },
    ])
  })

  it('does not extract hashtags from blockquoted indented code', async () => {
    expect(await getPostHashtagOccurrences({ markdown: '>     #hidden-code' })).toEqual([])
  })

  it('does not extract hashtags from code indented within a list item', async () => {
    expect(await getPostHashtagOccurrences({ markdown: '- item\n\n      #hidden-code' })).toEqual(
      [],
    )
  })

  it('does not extract hashtags from variable-length inline code spans', async () => {
    expect(
      await getPostHashtagOccurrences({ markdown: 'Keep ``#hidden ` code`` but #visible.' }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('honors Markdown backslash parity when finding hashtags', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown: String.raw`\#hidden \\#visible \\\#also-hidden`,
      }),
    ).toEqual([{ key: 'visible', authored: '#visible', source: 'markdown' }])
  })

  it('keeps hashtags following ordinary angle-bracket comparisons', async () => {
    expect(await getPostHashtagOccurrences({ markdown: 'I think 2 < 3 so #math > 1.' })).toEqual([
      { key: 'math', authored: '#math', source: 'markdown' },
    ])
  })

  it('excludes hashtags in HTML tags and autolinks', async () => {
    expect(
      await getPostHashtagOccurrences({
        markdown:
          '<span data-category="#hidden">#inside</span> <https://example.test/#ignored> #visible',
      }),
    ).toEqual([
      { key: 'inside', authored: '#inside', source: 'markdown' },
      { key: 'visible', authored: '#visible', source: 'markdown' },
    ])
  })

  it('does not return an authored token that exceeds the storage limit', async () => {
    expect(await getPostHashtagOccurrences({ markdown: `#${'_'.repeat(255)}a` })).toEqual([])
  })
})
