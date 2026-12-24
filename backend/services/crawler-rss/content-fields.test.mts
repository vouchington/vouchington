import { describe, expect, it } from 'vitest'
import { readContentFields } from './content-fields.mts'

const limits = { maxBytes: 1000, maxDescriptionCharacters: 100 }

describe('readContentFields', () => {
  it('skips fields that show nothing', () => {
    expect(
      readContentFields(
        {
          content: { encoded: '<p>&nbsp;</p>' },
          description: '<br>',
          summary: '<p>Shown &amp; <b>kept</b></p>',
        },
        limits,
      ),
    ).toEqual({
      body_html: '<p>Shown &amp; <b>kept</b></p>',
      description: 'Shown & kept',
    })
  })

  it('ignores script and style contents', () => {
    const summary = '<style>.a{color:red}</style><p>News</p><script>x()</script>'
    expect(
      readContentFields({ content: { encoded: '<script>x()</script>' }, summary }, limits),
    ).toEqual({ body_html: summary, description: 'News' })
  })

  it('keeps a body that is only an image', () => {
    const image = '<img src="https://example.com/comic.png">'
    expect(readContentFields({ description: image }, limits)).toEqual({ body_html: image })
  })

  it('reads a media description as plain text', () => {
    expect(
      readContentFields(
        { media: { group: { description: { value: 'a < b\n<i>c</i>' } } } },
        limits,
      ),
    ).toEqual({ body_html: 'a &lt; b<br>&lt;i&gt;c&lt;/i&gt;', description: 'a < b <i>c</i>' })
  })

  it('cuts a long description between characters', () => {
    const fields = readContentFields(
      { description: '😀'.repeat(5) },
      { ...limits, maxDescriptionCharacters: 3 },
    )
    expect(fields.description).toBe('😀'.repeat(3))
    expect(fields.body_html).toBe('😀'.repeat(5))
  })
})
