'use client'

import { useEffect } from 'react'

// The tags page metadata renders. The viewport tags come from the `viewport` export, not from it.
const PAGE_METADATA = [
  'title',
  'meta[name]:not([name="viewport"], [name="theme-color"], [name="color-scheme"])',
  'meta[property]',
  'link[rel="canonical"]',
  'link[rel="alternate"]',
  'link[rel="manifest"]',
].join(',')

// React keeps `__react*` keys on the nodes it owns. That is an internal detail, relied on until
// https://github.com/react/react/issues/38155 is fixed. Nothing is removed unless the same check
// finds a title React rendered, so a React that marks nodes differently removes nothing.
function isReactOwned(node: Node): boolean {
  return Object.keys(node).some(key => key.startsWith('__react'))
}

/**
 * Removes the first page's metadata tags after a navigation leaves them behind. React moves the
 * server's tags into `<head>` before it owns them, so a navigation that replaces their Suspense
 * boundary before it hydrated has nothing to remove them with (#11185).
 */
export function StaleMetadataCleanup() {
  useEffect(() => {
    const serverTags = new Set<Element>()
    function collect(node: Node) {
      if (node instanceof Element && node.matches(PAGE_METADATA) && !isReactOwned(node)) {
        serverTags.add(node)
      }
    }
    document.head.childNodes.forEach(collect)

    const observer = new MutationObserver(records => {
      const added = records.flatMap(record => Array.from(record.addedNodes))
      // React adopts the server's title when it hydrates, and inserts one only for a new page.
      if (added.some(node => node.nodeName === 'TITLE' && isReactOwned(node))) {
        // A tag React has not claimed holds no reference, so removing it is safe even if its
        // boundary hydrates later: React then renders a new one.
        serverTags.forEach(tag => {
          if (!isReactOwned(tag)) tag.remove()
        })
        serverTags.clear()
      } else if (document.readyState === 'loading') {
        // Only the server's document adds tags here; later scripts own theirs.
        added.forEach(collect)
      }
    })
    observer.observe(document.head, { childList: true })
    return () => observer.disconnect()
  }, [])

  return null
}
