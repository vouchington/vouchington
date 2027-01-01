/** Starts loading the article view, so it is ready when the reader opens an article. */
export function preloadArticle() {
  void import('./stepped-rss-article')
}
