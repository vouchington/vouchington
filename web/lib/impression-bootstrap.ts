// A streamed list can scroll out of view before React hydrates. Watch only while
// the HTML is being parsed. React takes over the observer and drains early hits.
export const IMPRESSION_BOOTSTRAP = `(() => {
  if (!window.IntersectionObserver || navigator.globalPrivacyControl === true) return
  const lists = new Map()
  const registered = new WeakSet()
  let claimed = new Set()
  window.takeImpressionList = id => {
    claimed?.add(id)
    const list = lists.get(id)
    lists.delete(id)
    return list
  }
  const parser = new MutationObserver(records => {
    const roots = new Set()
    for (const { target, addedNodes } of records) {
      if (target.dataset?.impressionList) roots.add(target)
      for (const node of addedNodes) {
        if (node.nodeType !== 1) continue
        if (node.dataset?.impressionList) roots.add(node)
        if (node.hasAttribute('data-rss-item-id')) {
          const root = node.closest('[data-impression-articles]')
          if (root) roots.add(root)
        }
      }
    }
    for (const root of roots) {
      const id = root.dataset.impressionList
      if (claimed.has(id)) continue
      let list = lists.get(id)
      if (!list) {
        list = { pending: [] }
        list.visible = target => list.pending.push(target)
        list.observer = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            list.observer.unobserve(entry.target)
            list.visible(entry.target)
          }
        })
        lists.set(id, list)
      }
      const rows = root.hasAttribute('data-impression-articles')
        ? root.querySelectorAll('[data-rss-item-id]')
        : root.children
      for (const row of rows) {
        if (registered.has(row)) continue
        registered.add(row)
        list.observer.observe(row)
      }
    }
  })
  parser.observe(document, { childList: true, subtree: true })
  document.addEventListener('DOMContentLoaded', () => {
    parser.disconnect()
    claimed = null
  }, { once: true })
})()`
