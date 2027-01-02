type ReportPage = { results: unknown[]; page_info: { end_cursor: string | null } }

/**
 * Reads a report list until the page that mentions `id`. Other tests in the shared database keep
 * reports dated in the far future, so a new report is not always on the first page.
 */
export async function readReportPageWith(
  id: string,
  readPage: (after: string | undefined) => Promise<ReportPage>,
): Promise<ReportPage> {
  let after: string | undefined
  for (;;) {
    const page = await readPage(after)
    const cursor = page.page_info.end_cursor
    if (!cursor || JSON.stringify(page.results).includes(id)) return page
    after = cursor
  }
}
