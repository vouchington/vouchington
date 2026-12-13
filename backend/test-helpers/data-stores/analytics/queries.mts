import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getAnalyticsLocalDir } from '@data-stores/analytics/backend-local'
import type { AnalyticsTableName } from '@data-stores/analytics/tables'

export async function readAnalyticsRows<
  Row extends Record<string, unknown> = Record<string, unknown>,
>(table: AnalyticsTableName, filters: Record<string, unknown>): Promise<Row[]> {
  const directory = join(getAnalyticsLocalDir(), table)
  let files: string[]
  try {
    files = await readdir(directory)
  } catch (err) {
    if (err instanceof Error && 'code' in err && err.code === 'ENOENT') return []
    throw err
  }
  const entries = Object.entries(filters)
  const rows: Row[] = []
  for (const file of files.toSorted()) {
    if (!file.endsWith('.jsonl')) continue
    const contents = await readFile(join(directory, file), 'utf8')
    for (const line of contents.split('\n')) {
      if (!line) continue
      const row: Row = JSON.parse(line)
      if (entries.every(([key, value]) => row[key] === value)) rows.push(row)
    }
  }
  return rows
}

export function queryTestAnalyticsAiCallsByKindAndModel(
  kind: string,
  model: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('ai_calls', { kind, model })
}

export function queryTestAnalyticsAiCallsByKindAndReason(
  kind: string,
  reason: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('ai_calls', { kind, reason })
}

export function queryTestAnalyticsApiUsageByUserId(
  userId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('api_usage', { user_id: userId })
}

export function queryTestAnalyticsAuthSessions(
  deviceId: string,
  sessionId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('auth_sessions', { device_id: deviceId, session_id: sessionId })
}

export function queryTestAnalyticsCrawlerRequestsByDomain(
  domain: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('crawler_requests', { domain })
}

export function queryTestAnalyticsCrawlerRequestsByDomainAndType<
  Row extends Record<string, unknown> = Record<string, unknown>,
>(domain: string, crawlerType: string): Promise<Row[]> {
  return readAnalyticsRows('crawler_requests', { domain, crawler_type: crawlerType })
}

export function queryTestAnalyticsCrawlerRequestsByDomainTypeAndStatus(
  domain: string,
  crawlerType: string,
  statusCode: number,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('crawler_requests', {
    domain,
    crawler_type: crawlerType,
    status_code: statusCode,
  })
}

export function queryTestAnalyticsCrawlerRequestsByDomainAndEventType(
  domain: string,
  eventType: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('crawler_requests', { domain, event_type: eventType })
}

export function queryTestAnalyticsVoteDrift(
  entityTable: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('pg_vote_drift', { entity_table: entityTable })
}

export function queryTestAnalyticsMcpToolCallsByRequestEventId(
  requestEventId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('mcp_tool_call', { request_event_id: requestEventId })
}

export function queryTestAnalyticsMcpToolCallsByUserId(
  userId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('mcp_tool_call', { user_id: userId })
}

export function queryTestAnalyticsWebClicks(
  pageKind: string,
  targetId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('web_click', { page_kind: pageKind, target_id: targetId })
}

export function queryTestAnalyticsWebPageViewsByKindAndPage(
  pageKind: string,
  pageId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('web_page_view', { page_kind: pageKind, page_id: pageId })
}

export function queryTestAnalyticsWebPageViewsByKindPageAndSession(
  pageKind: string,
  pageId: string,
  sessionId: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('web_page_view', {
    page_kind: pageKind,
    page_id: pageId,
    session_id: sessionId,
  })
}

export function queryTestAnalyticsPgQueryTimingByAnnotation(
  annotation: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('pg_query_timing', { annotation })
}

export function queryTestAnalyticsPgQueryTimingByAnnotationRowCountAndPool(
  annotation: string,
  rowCount: number,
  pool: string,
): Promise<Record<string, unknown>[]> {
  return readAnalyticsRows('pg_query_timing', { annotation, row_count: rowCount, pool })
}
