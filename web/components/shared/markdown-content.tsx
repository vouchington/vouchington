import {
  sanitizeHtmlFragment,
  sanitizeHtmlFragmentDemotingHeadings,
} from '@vouchington/html-sanitizer'
import { getContentLanguageDir } from '@ts-shared/languages/content-languages'
import { addLazyLoadingToImages, renderHtmlFragment } from './html-fragment'
import { MarkdownContentEnhancer } from './markdown-content-enhancer'
import type { MarkdownContentFeatures } from './markdown-content-features'

interface MarkdownContentProps {
  html?: string | null
  markdown?: string | null
  className?: string
  preview?: boolean
  lazyImages?: boolean
  /**
   * ISO 639-1 language of this content. Required so a call site chooses a
   * language explicitly. Null or undefined means the language is not known yet:
   * the element sets `lang=""` (unknown, not inherited) and `dir="auto"`.
   */
  lang: string | null | undefined
  /**
   * Post-hydration client-side enhancements. Only rendered when at least one
   * feature is explicitly enabled. HTML surfaces with links should opt into
   * UTM rewriting so outbound markdown anchors are consistently attributed.
   */
  features?: MarkdownContentFeatures
}

export function MarkdownContent({
  html,
  markdown,
  className,
  features,
  lang,
  preview = false,
  lazyImages = false,
}: MarkdownContentProps) {
  const htmlLang = lang ?? ''
  const safeHtml = preview
    ? sanitizeHtmlFragmentDemotingHeadings(html)
    : html
      ? sanitizeHtmlFragment(html)
      : undefined
  const contentHtml = safeHtml && lazyImages ? addLazyLoadingToImages(safeHtml) : safeHtml

  if (contentHtml) {
    const htmlClassName = className ? `markdown-content ${className}` : 'markdown-content'
    if (features?.code || features?.images || features?.eagerFirstImage || features?.utm) {
      return (
        <MarkdownContentEnhancer
          html={contentHtml}
          className={htmlClassName}
          features={features}
          lang={htmlLang}
        />
      )
    }

    const htmlContent = renderHtmlFragment(contentHtml)
    return (
      <div
        className={htmlClassName}
        lang={htmlLang}
        dir={getContentLanguageDir(lang)}
      >
        {htmlContent}
      </div>
    )
  }

  if (markdown) {
    return (
      <pre
        className={`whitespace-pre-wrap${className ? ` ${className}` : ''}`}
        lang={htmlLang}
        dir={getContentLanguageDir(lang)}
      >
        {markdown}
      </pre>
    )
  }

  return null
}
